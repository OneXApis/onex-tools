//! A rotation is scoped to an explicit list of profiles, bound to identities at creation.
use super::*;
#[cfg(test)]
#[path = "rotation_tests.rs"]
mod tests;
#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct Rotation {
    provider: String,
    members: HashMap<String, String>,
    active: String,
    tried: HashSet<String>,
    original: String,
    pub early: bool,
    pub return_home: bool,
    pub remember: bool,
}
fn changed() -> Fail {
    fail("changed", "Tài khoản đã thay đổi. / Account changed.")
}
fn fresh_capacity(x: &Entry, t: i64) -> bool {
    x.usage.as_ref().is_some_and(|u| {
        let mut known = false;
        for w in &u.windows {
            if w.reset || w.resets_at <= t {
                continue;
            }
            if !(0..=120).contains(&(t - w.at)) || w.pct >= 100. {
                return false;
            }
            known |= matches!(w.key.as_str(), "five_hour" | "seven_day");
        }
        known
    })
}
impl Rotation {
    pub fn new(c: &Core, p: &str, names: &[String]) -> R<Self> {
        let policy = crate::policy::load_policy(crate::policy::policy_path(&c.env)).policy;
        if !matches!(p, "codex" | "gemini")
            || policy.disable_providers.iter().any(|s| s == p)
            || (p == "codex" && policy.disable_health_check)
        {
            return Err(fail("policyOff", "Auto Switch unavailable"));
        }
        let active = c.active_profile(p).ok_or_else(changed)?;
        let mut members = HashMap::new();
        for x in c.list(p)? {
            if names.contains(&x.name) && x.plan != "api" && x.health.state != "relogin" {
                if let Some(id) = x.id.filter(|id| !id.is_empty()) {
                    members.insert(x.name, id);
                }
            }
        }
        if !members.contains_key(&active)
            || members.len() != names.len()
            || members.len() < 2
            || members.values().collect::<HashSet<_>>().len() != members.len()
        {
            return Err(fail("pool","Chọn tài khoản đang dùng và ít nhất một tài khoản khác còn đăng nhập. / Select the current and at least one other signed-in account."));
        }
        Ok(Self {
            provider: p.into(),
            members,
            original: active.clone(),
            early: false,
            return_home: false,
            remember: false,
            active,
            tried: HashSet::new(),
        })
    }
    pub fn valid(&self, c: &Core) -> bool {
        self.remember
            && self.members.contains_key(&self.original)
            && Self::new(c, &self.provider, &self.names())
                .is_ok_and(|v| v.members == self.members && v.active == self.active)
    }
    pub fn history(c: &Core, p: &str) -> Vec<Value> {
        read_json(&c.home.join(".ai-switch").join(format!("{p}-history.json")))
            .ok()
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default()
    }
    pub fn active(&self) -> &str {
        &self.active
    }
    pub fn names(&self) -> Vec<String> {
        self.members.keys().cloned().collect()
    }
    pub fn check(&self, c: &Core) -> R<()> {
        let p = &self.provider;
        if c.active_profile(p).as_ref() != Some(&self.active)
            || c.current(p).as_ref().map(|a| &a.id) != self.members.get(&self.active)
        {
            return Err(changed());
        }
        Ok(())
    }
    /// Only a server-confirmed full window can trigger a background switch.
    pub fn exhausted(&self, c: &Core) -> R<bool> {
        self.check(c)?;
        if self.provider != "codex" {
            return Ok(false);
        }
        let allowed = c.codex_permission(&self.active)?;
        self.check(c)?;
        let t = now();
        Ok(allowed == Some(false)
            || allowed.is_none()
                && c.read_usage("codex", &self.active).is_some_and(|u| {
                    u.windows.iter().any(|w| {
                        matches!(w.key.as_str(), "five_hour" | "seven_day")
                            && w.pct >= 100.
                            && w.resets_at > t
                            && (0..=30).contains(&(t - w.at))
                    })
                }))
    }
    fn eligible(&self, x: &Entry) -> bool {
        !x.active
            && x.name != self.active
            && self.members.contains_key(&x.name)
            && self.members.get(&x.name) == x.id.as_ref()
            && !self.tried.contains(&x.name)
            && x.health.state != "relogin"
            && x.limited.is_none()
    }
    pub fn advance(&mut self, c: &Core) -> R<String> {
        self.advance_while(c, || true)
    }
    pub fn advance_while(&mut self, c: &Core, running: impl Fn() -> bool) -> R<String> {
        self.check(c)?;
        let next = self.pick(c, None)?;
        self.apply(c, &next, "quota", running)
    }
    pub fn preview(&self, c: &Core) -> R<String> {
        Ok(self.pick(c, None)?.name)
    }
    pub fn provider(&self) -> &str {
        &self.provider
    }
    fn gemini_exhausted(&self, c: &Core) -> R<bool> {
        self.check(c)?;
        let unavailable = || {
            fail(
                "geminiQuota",
                "Không xác minh được hạn mức Gemini CLI 0.74.1. / Gemini quota unavailable.",
            )
        };
        if c.env.contains_key("AI_SWITCH_HOME")
            || crate::policy::load_policy(crate::policy::policy_path(&c.env))
                .policy
                .disable_health_check
        {
            return Err(unavailable());
        }
        let node = resolve_bin("node", "node", &c.env).ok_or_else(unavailable)?;
        let root = c
            .home
            .join("AppData/Roaming/npm/node_modules/@google/gemini-cli");
        if !root.join("package.json").is_file() {
            return Err(unavailable());
        }
        let mut env = c.env.clone();
        env.retain(|k, _| {
            !matches!(
                k.to_ascii_uppercase().as_str(),
                "NODE_OPTIONS"
                    | "GOOGLE_APPLICATION_CREDENTIALS"
                    | "GOOGLE_API_KEY"
                    | "GEMINI_API_KEY"
                    | "GOOGLE_GENAI_USE_VERTEXAI"
                    | "GOOGLE_GENAI_USE_GCA"
                    | "GOOGLE_GENAI_USE_GCE"
                    | "GEMINI_CLI_HOME"
            )
        });
        let result = run_cli(
            &node,
            &[
                "--input-type=module".into(),
                "-e".into(),
                include_str!("gemini-quota.mjs").into(),
                root.to_string_lossy().into_owned(),
            ],
            &env,
            &root,
            20000,
        );
        self.check(c)?;
        if result.code != Some(0) {
            return Err(unavailable());
        }
        let fractions: Vec<f64> =
            serde_json::from_str(&result.stdout).map_err(|_| unavailable())?;
        if fractions.is_empty() || fractions.iter().any(|n| !(0.0..=1.0).contains(n)) {
            return Err(unavailable());
        }
        Ok(fractions.iter().all(|&n| n == 0.))
    }
    pub fn monitor(&mut self, c: &Core, running: impl Fn() -> bool) -> R<Option<String>> {
        if self.provider == "gemini" {
            return if self.gemini_exhausted(c)? {
                self.advance_while(c, running).map(Some)
            } else {
                Ok(None)
            };
        }
        let full = self.exhausted(c)?;
        let near = self.early
            && c.read_usage("codex", &self.active).is_some_and(|u| {
                u.windows
                    .iter()
                    .any(|w| !w.reset && w.resets_at > now() && w.at >= now() - 60 && w.pct >= 95.)
            });
        if self.return_home {
            self.tried.retain(|n| c.limited_age("codex", n).is_some());
        }
        if full || near {
            let next = self.pick(c, None)?;
            return self
                .apply(c, &next, if full { "quota" } else { "early" }, running)
                .map(Some);
        }
        if self.return_home && self.original != self.active && !self.tried.contains(&self.original)
        {
            if let Ok(next) = self.pick(c, Some(&self.original)) {
                return self.apply(c, &next, "reset", running).map(Some);
            }
        }
        Ok(None)
    }
    fn pick(&self, c: &Core, target: Option<&str>) -> R<Entry> {
        self.check(c)?;
        let p = &self.provider;
        let mut confirmed = HashSet::new();
        if p == "codex" {
            for x in c
                .list(p)?
                .iter()
                .filter(|x| self.eligible(x) && target.is_none_or(|n| n == x.name))
            {
                if matches!(c.codex_permission(&x.name), Ok(None | Some(true))) {
                    confirmed.insert(x.name.clone());
                }
            }
        }
        self.check(c)?;
        let t = now();
        let mut rows: Vec<_> = c
            .list(p)?
            .into_iter()
            .filter(|x| {
                self.eligible(x)
                    && (p != "codex"
                        || confirmed.contains(&x.name)
                            && fresh_capacity(x, t)
                            && (!self.early
                                || x.usage.as_ref().is_some_and(|u| {
                                    u.windows
                                        .iter()
                                        .all(|w| w.reset || w.resets_at <= t || w.pct < 95.)
                                })))
            })
            .collect();
        rows.sort_by(|a, b| {
            workspace::rank(b, t)
                .cmp(&workspace::rank(a, t))
                .then(b.pinned.cmp(&a.pinned))
                .then(a.name.cmp(&b.name))
        });
        rows.into_iter().next().ok_or_else(|| {
            fail(
                "noBackup",
                "Không còn tài khoản dự phòng phù hợp. / No eligible backup.",
            )
        })
    }
    fn apply(
        &mut self,
        c: &Core,
        next: &Entry,
        reason: &str,
        running: impl Fn() -> bool,
    ) -> R<String> {
        let p = &self.provider;
        self.check(c)?;
        let dir = c.pdir(p, &next.name)?;
        let saved_id = if p == "codex" {
            c.codex_account_from(&dir.join("auth.json")).map(|a| a.id)
        } else {
            read_json(&dir.join("google_accounts.json"))
                .ok()
                .and_then(|v| v["active"].as_str().map(String::from))
        };
        if saved_id != next.id || c.meta_of(p, &dir).0 != next.id {
            return Err(changed());
        }
        if !running() {
            return Err(changed());
        }
        let selected = c.use_profile(p, &next.name)?;
        if selected.as_ref().map(|x| &x.id) != next.id.as_ref() {
            return Err(changed());
        }
        if reason != "reset" {
            let _ = c.mark_limited(p, &self.active);
            self.tried.insert(self.active.clone());
        }
        let mut log = Self::history(c, p);
        log.insert(
            0,
            json!({"at":now(),"from":self.active,"to":next.name,"reason":reason}),
        );
        log.truncate(50);
        let _ = write_atomic(
            &c.home.join(".ai-switch").join(format!("{p}-history.json")),
            json!(log).to_string().as_bytes(),
        );
        self.active = next.name.clone();
        Ok(self.active.clone())
    }
}
