use super::*;

/// Máy giả: mỗi tài khoản có một file `<tên>.limits` mô tả câu trả lời của Codex App Server.
struct Lab {
    home: PathBuf,
    c: Core,
}
impl Lab {
    fn new(accounts: &[(&str, &str, &str)]) -> Option<Lab> {
        let home = std::env::temp_dir().join(format!("aisw-watch-{}", rand_hex(8)));
        fs::create_dir_all(&home).unwrap();
        let mut env: HashMap<_, _> = std::env::vars()
            .filter(|(k, _)| {
                matches!(
                    k.to_ascii_uppercase().as_str(),
                    "PATH" | "PATHEXT" | "SYSTEMROOT" | "WINDIR" | "TEMP" | "TMP"
                )
            })
            .collect();
        let Some(node) = resolve_bin("node", "node", &env) else {
            let _ = fs::remove_dir_all(&home);
            return None;
        };
        env.insert(
            "AI_SWITCH_CODEX_BIN".to_owned(),
            node.file.to_string_lossy().into_owned(),
        );
        let fake = home.join("mock.js");
        fs::write(&fake, r#"
const fs=require('fs'),path=require('path');
const email=JSON.parse(fs.readFileSync(path.join(process.env.CODEX_HOME,'auth.json'))).fake;
fs.appendFileSync(path.join(__dirname,'calls'),email[0]);
const r=JSON.parse(fs.readFileSync(path.join(__dirname,email[0]+'.limits')));
if(r.offline)process.exit(1);
const at=m=>Math.floor(Date.now()/1000)+m*60;
const rateLimits={};
if(r.five!=null)rateLimits.primary={usedPercent:r.five,windowDurationMins:300,resetsAt:at(30)};
if(r.week!=null)rateLimits.secondary={usedPercent:r.week,windowDurationMins:10080,resetsAt:at(4000)};
require('readline').createInterface({input:process.stdin}).on('line',line=>{
  const {id}=JSON.parse(line);if(!id)return;
  const result=id===1?{}:id===2?{account:{type:'chatgpt',email}}:{ordinaryUsageAllowed:!r.blocked,rateLimits};
  console.log(JSON.stringify({id,result}));
});
"#).unwrap();
        env.insert("AI_SWITCH_CODEX_BASEARGS".into(), json!([fake]).to_string());
        let c = Core::new(home.clone(), env);
        for (n, workspace, plan) in accounts {
            let email = format!("{n}@example.org");
            // {"email":"<chữ>@example.org"} mã hoá base64url
            let jwt = match *n {
                "a" => "eyJlbWFpbCI6ImFAZXhhbXBsZS5vcmcifQ",
                "b" => "eyJlbWFpbCI6ImJAZXhhbXBsZS5vcmcifQ",
                _ => "eyJlbWFpbCI6ImNAZXhhbXBsZS5vcmcifQ",
            };
            let d = home.join(".codex-profiles").join(n);
            write_atomic(&d.join("account.json"), json!({"id":workspace,"email":email,"plan":plan}).to_string().as_bytes()).unwrap();
            write_atomic(&d.join("auth.json"), json!({"fake":email,"tokens":{"account_id":workspace,"id_token":format!("x.{jwt}.x"),"refresh_token":"fake"}}).to_string().as_bytes()).unwrap();
        }
        c.use_profile("codex", "a").unwrap();
        Some(Lab { home, c })
    }
    fn team() -> Option<Lab> {
        Lab::new(&[("a", "team", "team"), ("b", "team", "team"), ("c", "team", "team")])
    }
    fn set(&self, name: &str, v: Value) {
        fs::write(self.home.join(format!("{name}.limits")), v.to_string()).unwrap();
    }
    fn pool(&self, names: &[&str]) -> Rotation {
        let names: Vec<String> = names.iter().map(|s| s.to_string()).collect();
        Rotation::new(&self.c, "codex", &names, false).unwrap()
    }
    /// Giả như các khung đã lưu của một tài khoản vừa qua giờ reset.
    fn past_reset(&self, name: &str) {
        let f = self.home.join(".codex-profiles").join(name).join(".usage.json");
        let mut u = read_json(&f).unwrap();
        for w in u["windows"].as_array_mut().unwrap() {
            w["resetsAt"] = json!(now() - 5);
        }
        write_atomic(&f, u.to_string().as_bytes()).unwrap();
    }
    fn calls(&self) -> usize {
        fs::read_to_string(self.home.join("calls")).unwrap_or_default().len()
    }
}
impl Drop for Lab {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.home);
    }
}
fn code<T>(r: R<T>) -> String {
    r.err().map(|e| e.code).unwrap_or_default()
}

#[test]
fn early_switch_reset_cancel_and_restore() {
    let Some(l) = Lab::team() else { return };
    l.set("a", json!({"five":95}));
    l.set("b", json!({"five":20}));
    let mut pool = l.pool(&["a", "b"]);
    pool.remember = true;
    pool.return_home = true;
    assert!(pool.monitor(&l.c, || true).unwrap().is_none());
    pool.early = true;
    assert!(pool.monitor(&l.c, || false).is_err());
    assert_eq!(l.c.active_profile("codex").as_deref(), Some("a"));
    assert_eq!(pool.monitor(&l.c, || true).unwrap().as_deref(), Some("b"));
    // Chuyển sớm: a vẫn còn 5% nên không được ghi là hết hạn mức.
    assert!(l.c.limited_age("codex", "a").is_none());
    let mut again: Rotation = serde_json::from_value(json!(pool)).unwrap();
    assert!(again.revive(&l.c));
    assert!(again.monitor(&l.c, || true).unwrap().is_none());
    // Khung của a chưa tới giờ reset thì không hỏi lại a; tới giờ rồi thì quay về.
    let before = l.calls();
    assert!(again.monitor(&l.c, || true).unwrap().is_none());
    assert_eq!(l.calls(), before);
    l.set("a", json!({"five":0}));
    l.past_reset("a");
    assert_eq!(again.monitor(&l.c, || true).unwrap().as_deref(), Some("a"));
    let rows = Rotation::history(&l.c, "codex");
    assert_eq!((&rows[0]["reason"], &rows[1]["reason"]), (&json!("reset"), &json!("early")));
}

#[test]
fn near_limit_without_backup_keeps_the_current_account() {
    let Some(l) = Lab::team() else { return };
    l.set("a", json!({"five":95}));
    l.set("b", json!({"five":96}));
    let mut pool = l.pool(&["a", "b"]);
    pool.early = true;
    assert_eq!(code(pool.monitor(&l.c, || true)), "noBackup");
    assert_eq!(l.c.active_profile("codex").as_deref(), Some("a"));
    assert!(l.c.limited_age("codex", "a").is_none());
    // Hết hẳn thì b còn 4% vẫn hơn là dừng.
    l.set("a", json!({"five":100,"blocked":true}));
    assert_eq!(pool.monitor(&l.c, || true).unwrap().as_deref(), Some("b"));
    assert!(l.c.limited_age("codex", "a").is_some());
}

#[test]
fn offline_recovers_and_a_used_up_account_returns_after_reset() {
    let Some(l) = Lab::team() else { return };
    l.set("a", json!({"offline":true}));
    l.set("b", json!({"five":10}));
    let mut pool = l.pool(&["a", "b"]);
    for _ in 0..4 {
        assert!(pool.monitor(&l.c, || true).is_err());
    }
    l.set("a", json!({"five":100,"blocked":true}));
    assert_eq!(pool.monitor(&l.c, || true).unwrap().as_deref(), Some("b"));
    // a đã reset, b hết: phải quay lại dùng a dù không bật "quay lại tài khoản ban đầu".
    l.past_reset("a");
    l.c.limits_clear("codex", Some("a")).unwrap();
    l.set("a", json!({"five":1}));
    l.set("b", json!({"five":100,"blocked":true}));
    assert_eq!(pool.monitor(&l.c, || true).unwrap().as_deref(), Some("a"));
    // Không hỏi được dự phòng thì là lỗi tạm thời, không phải "hết dự phòng".
    l.set("a", json!({"five":100,"blocked":true}));
    l.c.limits_clear("codex", None).unwrap();
    l.set("b", json!({"offline":true}));
    assert!(!matches!(code(pool.monitor(&l.c, || true)).as_str(), "" | "noBackup"));
}

#[test]
fn follows_manual_switch_and_waits_outside_the_group() {
    let Some(l) = Lab::team() else { return };
    for n in ["a", "b", "c"] {
        l.set(n, json!({"five":10}));
    }
    let mut pool = l.pool(&["a", "b"]);
    pool.return_home = true;
    pool.remember = true;
    l.c.use_profile("codex", "b").unwrap();
    assert!(pool.monitor(&l.c, || true).unwrap().is_none());
    assert_eq!(pool.active(), "b");
    assert_eq!(l.c.active_profile("codex").as_deref(), Some("b")); // không tự kéo về a
    l.c.use_profile("codex", "c").unwrap();
    assert_eq!(code(pool.monitor(&l.c, || true)), "outside");
    assert!(pool.revive(&l.c));
    l.c.use_profile("codex", "a").unwrap();
    assert!(pool.monitor(&l.c, || true).unwrap().is_none());
    assert_eq!(pool.active(), "a");
    fs::remove_dir_all(l.home.join(".codex-profiles").join("b")).unwrap();
    assert!(!pool.revive(&l.c));
}

#[test]
fn ignores_a_window_codex_no_longer_reports() {
    let Some(l) = Lab::team() else { return };
    l.set("a", json!({"five":100,"week":50,"blocked":true}));
    l.set("b", json!({"week":20}));
    let old = json!({"limit_id":"codex","primary":{"used_percent":30,"window_minutes":300,"resets_at":now()+3600}});
    l.c.record_usage("codex", "b", &codex_usage(&old), "live", now() - 600).unwrap();
    let mut pool = l.pool(&["a", "b"]);
    assert_eq!(pool.monitor(&l.c, || true).unwrap().as_deref(), Some("b"));
}

#[test]
fn picks_the_same_account_as_the_main_list() {
    let Some(l) = Lab::team() else { return };
    l.set("a", json!({"five":100,"blocked":true}));
    l.set("b", json!({"five":60,"week":60}));
    l.set("c", json!({"five":30,"week":30}));
    let mut pool = l.pool(&["a", "b", "c"]);
    let preview = pool.preview(&l.c).unwrap();
    assert_eq!(Some(&preview), l.c.next_account("codex", &["a".into()]).unwrap().as_ref());
    assert_eq!(pool.monitor(&l.c, || true).unwrap(), Some(preview));
}

#[test]
fn asks_before_mixing_workspaces() {
    let names = ["a".to_string(), "b".to_string()];
    let Some(l) = Lab::new(&[("a", "acme", "team"), ("b", "other", "business")]) else { return };
    assert_eq!(code(Rotation::new(&l.c, "codex", &names, false)), "crossWorkspace");
    assert!(Rotation::new(&l.c, "codex", &names, true).is_ok());
    // Hai gói cá nhân của cùng một người thì không cần hỏi.
    let Some(l) = Lab::new(&[("a", "u1", "plus"), ("b", "u2", "pro")]) else { return };
    assert!(Rotation::new(&l.c, "codex", &names, false).is_ok());
}

#[test]
fn never_monitors_gemini() {
    let home = std::env::temp_dir().join(format!("aisw-gem-{}", rand_hex(8)));
    let c = Core::new(home.clone(), HashMap::new());
    for n in ["a", "b"] {
        for d in [home.join(".gemini-profiles").join(n), home.join(".gemini")] {
            let email = format!("{n}@example.org");
            write_atomic(&d.join("account.json"), json!({"id":email,"email":email}).to_string().as_bytes()).unwrap();
            write_atomic(&d.join("google_accounts.json"), json!({"active":email}).to_string().as_bytes()).unwrap();
            write_atomic(&d.join("oauth_creds.json"), json!({"refresh_token":"fake"}).to_string().as_bytes()).unwrap();
        }
    }
    let mut pool = Rotation::new(&c, "gemini", &["a".into(), "b".into()], false).unwrap();
    assert_eq!(code(pool.monitor(&c, || true)), "badProvider");
    let _ = fs::remove_dir_all(home);
}
