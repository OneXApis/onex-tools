use super::*;
#[test]
fn monitor_early_reset_cancel_and_restore() {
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
        return;
    };
    env.insert(
        "AI_SWITCH_CODEX_BIN".to_owned(),
        node.file.to_string_lossy().into_owned(),
    );
    let fake = home.join("mock.js");
    fs::write(&fake,r#"
 const fs=require('fs'),path=require('path'), dir=process.env.CODEX_HOME;
 const email=JSON.parse(fs.readFileSync(path.join(dir,'auth.json'))).fake;
 const pct=email==='a@example.org'&&!fs.existsSync(path.join(__dirname,'reset'))?95:20;
 require('readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id}=JSON.parse(line);if(!id)return;
 const result=id===1?{}:id===2?{account:{type:'chatgpt',email}}:{ordinaryUsageAllowed:true,rateLimits:{primary:{usedPercent:pct,windowDurationMins:300,resetsAt:Math.floor(Date.now()/1000)+1800}}};
 console.log(JSON.stringify({id,result}));
 });
 "#).unwrap();
    env.insert("AI_SWITCH_CODEX_BASEARGS".into(), json!([fake]).to_string());
    let c = Core::new(home.clone(), env);
    for (n, email, jwt) in [
        ("a", "a@example.org", "eyJlbWFpbCI6ImFAZXhhbXBsZS5vcmcifQ"),
        ("b", "b@example.org", "eyJlbWFpbCI6ImJAZXhhbXBsZS5vcmcifQ"),
    ] {
        let d = home.join(".codex-profiles").join(n);
        write_atomic(
            &d.join("account.json"),
            json!({"id":"team","email":email,"plan":"team"})
                .to_string()
                .as_bytes(),
        )
        .unwrap();
        write_atomic(&d.join("auth.json"),json!({"fake":email,"tokens":{"account_id":"team","id_token":format!("x.{jwt}.x"),"refresh_token":"fake"}}).to_string().as_bytes()).unwrap();
    }
    c.use_profile("codex", "a").unwrap();
    let mut pool = Rotation::new(&c, "codex", &["a".into(), "b".into()]).unwrap();
    pool.remember = true;
    pool.return_home = true;
    assert!(pool.monitor(&c, || true).unwrap().is_none());
    pool.early = true;
    assert!(pool.monitor(&c, || false).is_err());
    assert_eq!(c.active_profile("codex").as_deref(), Some("a"));
    assert_eq!(pool.monitor(&c, || true).unwrap().as_deref(), Some("b"));
    let mut restored: Rotation = serde_json::from_value(json!(pool)).unwrap();
    assert!(restored.valid(&c));
    assert!(restored.monitor(&c, || true).unwrap().is_none());
    fs::write(home.join("reset"), "").unwrap();
    c.limits_clear("codex", Some("a")).unwrap();
    assert_eq!(restored.monitor(&c, || true).unwrap().as_deref(), Some("a"));
    assert!(!pool.valid(&c));
    let rows = Rotation::history(&c, "codex");
    assert_eq!(rows[0]["reason"], "reset");
    assert_eq!(rows[1]["reason"], "early");
    fs::remove_dir_all(home).unwrap();
}
