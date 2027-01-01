//! Local workspace presets and opt-in, aggregate-only reporting.
use super::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Mutex;
static LOCK: Mutex<()> = Mutex::new(());
const DAY: i64 = 86400;
fn invalid() -> Fail {
    fail(
        "workspace",
        "Kiểm tra tên, thư mục, URL HTTPS và dữ liệu nhập.",
    )
}
fn id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
}
fn endpoint(s: &str) -> bool {
    url::Url::parse(s).is_ok_and(|u| {
        u.scheme() == "https"
            && u.has_host()
            && u.username() == ""
            && u.password().is_none()
            && u.query().is_none()
            && u.fragment().is_none()
            && s.len() <= 400
    })
}
#[derive(Default, Serialize, Deserialize, Clone)]
#[serde(default, deny_unknown_fields)]
pub struct Workspace {
    pub dir: String,
    pub provider: String,
    pub profile: String,
    pub model: String,
    pub standard: bool,
    pub skills: Vec<String>,
    pub mcp: BTreeMap<String, String>,
    pub endpoint: String,
    pub key_env: String,
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
struct Cost {
    day: i64,
    project: String,
    model: String,
    input: u64,
    output: u64,
    input_rate: f64,
    output_rate: f64,
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
struct Report {
    day: i64,
    accounts: u32,
    limited: u32,
    input: u64,
    output: u64,
    usd: f64,
}
#[derive(Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Data {
    workspaces: BTreeMap<String, Workspace>,
    costs: BTreeMap<String, Cost>,
    team: BTreeMap<String, Report>,
}
fn valid_amount(n: f64) -> bool {
    (0.0..=1e6).contains(&n)
}
impl Cost {
    fn usd(&self) -> f64 {
        (self.input as f64 * self.input_rate + self.output as f64 * self.output_rate) / 1e6
    }
}
impl Workspace {
    fn check(&self) -> R<()> {
        let claude = self.provider == "claude";
        if !matches!(self.provider.as_str(), "claude" | "codex")
            || !Path::new(&self.dir).is_absolute()
            || !Path::new(&self.dir).is_dir()
            || (!self.model.is_empty() && !id(&self.model))
            || (!claude
                && (self.standard
                    || !self.skills.is_empty()
                    || !self.mcp.is_empty()
                    || !self.endpoint.is_empty()))
            || self.mcp.iter().any(|(k, v)| !id(k) || !endpoint(v))
            || self.skills.iter().any(|s| !id(s))
        {
            return Err(invalid());
        }
        if self.endpoint.is_empty() {
            if (self.profile != "@best" && !id(&self.profile)) || !self.key_env.is_empty() {
                return Err(invalid());
            }
        } else if !endpoint(&self.endpoint)
            || !self.profile.is_empty()
            || !Regex::new("^AISW_[A-Z0-9_]{1,48}_KEY$")
                .unwrap()
                .is_match(&self.key_env)
        {
            return Err(invalid());
        }
        Ok(())
    }
}
impl Core {
    fn plugin(&self) -> PathBuf {
        self.home.join("onex-claude-standard/plugins/onex-standard")
    }
    fn data_dir(&self) -> PathBuf {
        self.home.join(".ai-switch")
    }
    fn data(&self) -> R<Data> {
        let path = self.data_dir().join("workspace.json");
        if !path.try_exists()? {
            return Ok(Data::default());
        }
        Ok(serde_json::from_value(read_json(&path)?)?)
    }
    pub fn workspace_edit(&self, kind: &str, key: &str, value: Value) -> R<()> {
        let _guard = LOCK.lock().map_err(|_| invalid())?;
        if !id(key) {
            return Err(invalid());
        }
        let mut d = self.data()?;
        let today = now() / DAY;
        match kind {
            "workspaces" => {
                if value.is_null() {
                    d.workspaces.remove(key);
                } else {
                    let w: Workspace = serde_json::from_value(value).map_err(|_| invalid())?;
                    w.check()?;
                    d.workspaces.insert(key.into(), w);
                }
            }
            "costs" => {
                if value.is_null() {
                    d.costs.remove(key);
                } else {
                    let v: Cost = serde_json::from_value(value).map_err(|_| invalid())?;
                    if !(today - 29..=today).contains(&v.day)
                        || !id(&v.project)
                        || !id(&v.model)
                        || v.input > 1_000_000_000
                        || v.output > 1_000_000_000
                        || !valid_amount(v.input_rate)
                        || !valid_amount(v.output_rate)
                    {
                        return Err(invalid());
                    }
                    d.costs.insert(key.into(), v);
                }
            }
            "team" => {
                if value.is_null() {
                    d.team.remove(key);
                } else {
                    let v: Report = serde_json::from_value(value).map_err(|_| invalid())?;
                    if !(today - 29..=today).contains(&v.day)
                        || v.accounts > 10000
                        || v.limited > v.accounts
                        || v.input > 1_000_000_000_000
                        || v.output > 1_000_000_000_000
                        || !valid_amount(v.usd)
                    {
                        return Err(invalid());
                    }
                    d.team.insert(key.into(), v);
                }
            }
            _ => return Err(invalid()),
        }
        d.team.retain(|_, v| v.day >= today - 29);
        d.costs.retain(|_, v| v.day >= today - 29);
        write_atomic(
            &self.data_dir().join("workspace.json"),
            &serde_json::to_vec(&d)?,
        )
    }
    pub(super) fn history_sample(
        &self,
        p: &str,
        name: &str,
        wins: &[UsageWindow],
        at: i64,
    ) -> R<()> {
        let _guard = LOCK.lock().map_err(|_| invalid())?;
        let path = self.pdir(p, name)?.join(".daily.json");
        let mut days: BTreeMap<i64, BTreeMap<String, f64>> = if path.exists() {
            serde_json::from_value(read_json(&path)?)?
        } else {
            BTreeMap::new()
        };
        for w in wins.iter().filter(|w| w.at == at) {
            let pct = days
                .entry(at / DAY)
                .or_default()
                .entry(w.key.clone())
                .or_default();
            *pct = pct.max(w.pct);
        }
        days.retain(|day, _| (*day >= now() / DAY - 29) && *day <= now() / DAY);
        write_atomic(&path, &serde_json::to_vec(&days)?)
    }
    pub fn workspace_view(&self, providers: &[String]) -> R<Value> {
        let mut d = self.data()?;
        let mut rows = vec![];
        let mut report = Report {
            day: now() / DAY,
            accounts: 0,
            limited: 0,
            input: 0,
            output: 0,
            usd: 0.,
        };
        for p in providers {
            for e in self.list(p)? {
                report.accounts += 1;
                if e.limited.is_some() {
                    report.limited += 1
                }
                let path = self.pdir(p, &e.name)?.join(".daily.json");
                let days: BTreeMap<i64, BTreeMap<String, f64>> = read_json(&path)
                    .ok()
                    .and_then(|v| serde_json::from_value(v).ok())
                    .unwrap_or_default();
                let score = rank(&e, now());
                rows.push(json!({"provider":p,"name":e.name,"score":score,"active":e.active,"limited":e.limited.is_some(),"relogin":e.health.state=="relogin","plan":e.plan,"days":days,"usage":e.usage.map(|u|u.json())}));
            }
        }
        d.workspaces.retain(|_, w| providers.contains(&w.provider));
        d.costs.retain(|_, v| v.day >= report.day - 29);
        d.team.retain(|_, v| v.day >= report.day - 29);
        for v in d.costs.values().filter(|v| v.day == report.day) {
            report.input += v.input;
            report.output += v.output;
            report.usd += v.usd();
        }
        let plugin = self.plugin();
        let registry: Vec<_> = fs::read_dir(plugin.join("repos"))
            .into_iter().flatten().flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .filter_map(|s|s.strip_suffix(".json").map(String::from))
            .filter(|s| id(s))
            .collect();
        let skills: Vec<_> = fs::read_dir(plugin.join("skills"))
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.path().join("SKILL.md").is_file())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|s| id(s))
            .collect();
        Ok(
            json!({"rows":rows,"data":d,"report":report,"standard":plugin.join(".claude-plugin/plugin.json").is_file(),"standardHooks":plugin.join("hooks/hooks.json").is_file(),"standardAgents":fs::read_dir(plugin.join("agents")).into_iter().flatten().flatten().filter(|e|e.path().extension().is_some_and(|s|s=="md")).count(),"skills":skills,"registry":registry,"providers":providers}),
        )
    }
    pub fn workspace_launch(
        &self,
        key: &str,
    ) -> R<(Workspace, Vec<String>, HashMap<String, String>)> {
        if !id(key) {
            return Err(invalid());
        }
        let mut w = self.data()?.workspaces.remove(key).ok_or_else(invalid)?;
        w.check()?;
        if w.profile == "@best" {
            let t = now();
            w.profile = self
                .list(&w.provider)?
                .into_iter()
                .filter_map(|e| rank(&e, t).filter(|s| *s > 0).map(|s| (s, e.name)))
                .max()
                .map(|(_, name)| name)
                .ok_or_else(|| {
                    fail(
                        "noFreshQuota",
                        "Không có tài khoản đủ dữ liệu mới. / No fresh quota.",
                    )
                })?;
        }
        let mut args = vec![];
        let mut env = self.env.clone();
        let dir = self.data_dir().join("runs").join(key);
        if !w.model.is_empty() {
            args.extend(["--model".into(), w.model.clone()]);
        }
        let plugin = self.plugin();
        if w.standard {
            if !plugin.join(".claude-plugin/plugin.json").is_file() {
                return Err(fail("standard", "Thiếu plugin OneX Standard"));
            }
            args.extend(["--plugin-dir".into(), plugin.to_string_lossy().into_owned()]);
        } else if !w.skills.is_empty() {
            let root = dir.join(format!("selected-{}-{}", std::process::id(), now_ms()));
            for skill in &w.skills {
                let src = plugin.join("skills").join(skill).join("SKILL.md");
                write_atomic(
                    &root.join("skills").join(skill).join("SKILL.md"),
                    &fs::read(src)?,
                )?;
            }
            args.extend(["--plugin-dir".into(), root.to_string_lossy().into_owned()]);
        }
        if !w.mcp.is_empty() {
            let servers: Map<_, _> = w
                .mcp
                .iter()
                .map(|(k, url)| (k.clone(), json!({"type":"http","url":url})))
                .collect();
            let path = dir.join("mcp.json");
            write_atomic(&path, &serde_json::to_vec(&json!({"mcpServers":servers}))?)?;
            args.extend(["--mcp-config".into(), path.to_string_lossy().into_owned()]);
        }
        if w.endpoint.is_empty() {
            env.retain(|k, _| !k.to_ascii_uppercase().starts_with("AISW_"));
            let side = self.side(&w.provider, &w.profile)?;
            env.insert(
                self.provider(&w.provider)?
                    .side_env
                    .ok_or_else(invalid)?
                    .into(),
                side.to_string_lossy().into_owned(),
            );
        } else {
            let k = env
                .get(&w.key_env)
                .filter(|s| !s.is_empty())
                .cloned()
                .ok_or_else(|| fail("missingKey", "Thiếu biến môi trường AISW_*_KEY"))?;
            env.retain(|k, _| {
                !k.to_ascii_uppercase().starts_with("ANTHROPIC_")
                    && !k.to_ascii_uppercase().starts_with("CLAUDE_")
                    && !k.starts_with("AISW_")
            });
            fs::create_dir_all(dir.join("api"))?;
            env.insert(
                "CLAUDE_CONFIG_DIR".into(),
                dir.join("api").to_string_lossy().into_owned(),
            );
            env.insert("ANTHROPIC_BASE_URL".into(), w.endpoint.clone());
            env.insert("ANTHROPIC_API_KEY".into(), k);
        }
        Ok((w, args, env))
    }
}
// Score the tightest quota window. Ignore stale measurements and penalise early exhaustion.
pub(super) fn rank(e: &Entry, t: i64) -> Option<i64> {
    if e.limited.is_some() || e.health.state == "relogin" {
        return None;
    }
    let mut score = 100.0_f64;
    let mut seen = false;
    for w in &e.usage.as_ref()?.windows {
        if w.reset || w.resets_at <= t {
            continue;
        }
        if w.pct >= 100. || w.at > t || t - w.at > 7200 {
            return None;
        }
        seen = true;
        let hit = w
            .forecast
            .as_ref()
            .and_then(|f| f.hit_at)
            .unwrap_or(w.resets_at);
        let penalty = ((w.resets_at - hit).max(0) as f64 / (w.resets_at - t) as f64).min(1.) * 35.;
        let bonus = if w.resets_at - t <= 3600 { 5. } else { 0. };
        score = score.min(100. - w.pct - penalty - (t - w.at) as f64 / 360. + bonus);
    }
    seen.then_some(score.max(0.).round() as i64)
}
