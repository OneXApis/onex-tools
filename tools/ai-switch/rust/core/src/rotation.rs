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
    original: String,
    pub early: bool,
    pub return_home: bool,
    pub remember: bool,
    /// Người dùng đã đồng ý dùng chung ngữ cảnh giữa nhiều workspace.
    #[serde(default)]
    pub cross: bool,
    #[serde(skip)]
    checked_at: i64,
    #[serde(skip)]
    home_at: i64,
}
/// Còn từ mức này trở lên thì coi là sắp hết (chuyển sớm khi còn 5%).
const NEAR: f64 = 95.;
/// Hỏi lại Codex mỗi 5 phút; từ 80% trở lên thì hỏi mỗi lượt theo dõi.
const CHECK_EVERY: i64 = 300;
const BUSY_PCT: f64 = 80.;
fn changed() -> Fail {
    fail("changed", "Tài khoản đã thay đổi. / Account changed.")
}
fn fresh_capacity(x: &Entry, t: i64, max: f64) -> bool {
    x.usage.as_ref().is_some_and(|u| {
        let mut known = false;
        for w in &u.windows {
            if w.reset || w.resets_at <= t {
                continue;
            }
            if !(0..=120).contains(&(t - w.at)) || w.pct >= max {
                return false;
            }
            known |= matches!(w.key.as_str(), "five_hour" | "seven_day");
        }
        known
    })
}
/// Nơi chứa dữ liệu của tài khoản: workspace (Codex), tên miền email (Gemini). Các gói cá nhân Codex tính chung một nơi.
fn space(p: &str, x: &Entry) -> String {
    if p == "codex" {
        return x.workspace().unwrap_or_default();
    }
    x.email.rsplit('@').next().unwrap_or("").to_lowercase()
}
impl Rotation {
    pub fn new(c: &Core, p: &str, names: &[String], cross: bool) -> R<Self> {
        let policy = crate::policy::load_policy(crate::policy::policy_path(&c.env)).policy;
        if !matches!(p, "codex" | "gemini")
            || policy.disable_providers.iter().any(|s| s == p)
            || (p == "codex" && policy.disable_health_check)
        {
            return Err(fail("policyOff", "Auto Switch unavailable"));
        }
        let active = c.active_profile(p).ok_or_else(changed)?;
        let mut members = HashMap::new();
        let mut spaces = HashSet::new();
        for x in c.list(p)? {
            if names.contains(&x.name) && x.plan != "api" && x.health.state != "relogin" {
                let place = space(p, &x);
                if let Some(id) = x.id.filter(|id| !id.is_empty()) {
                    spaces.insert(place);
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
        if spaces.len() > 1 && !cross {
            return Err(fail("crossWorkspace","Các tài khoản thuộc workspace khác nhau. Hãy xác nhận được phép dùng chung nội dung. / Accounts belong to different workspaces. Confirm that sharing context is allowed."));
        }
        Ok(Self {
            provider: p.into(),
            members,
            original: active.clone(),
            early: false,
            return_home: false,
            remember: false,
            cross,
            checked_at: 0,
            home_at: 0,
            active,
        })
    }
    /// Mở lại cấu hình đã lưu: bỏ tài khoản không còn hoặc đã đổi chủ. Cần đăng nhập lại chỉ là tạm thời nên vẫn giữ.
    pub fn revive(&mut self, c: &Core) -> bool {
        if !self.remember || self.provider != "codex" {
            return false;
        }
        let Ok(rows) = c.list(&self.provider) else {
            return true;
        };
        self.members
            .retain(|n, id| rows.iter().any(|x| &x.name == n && x.id.as_ref() == Some(id)));
        if !self.members.contains_key(&self.original) {
            self.original = self.active.clone();
        }
        self.members.len() >= 2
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
    /// Người dùng tự đổi sang tài khoản khác trong nhóm thì theo luôn và coi đó là tài khoản gốc mới.
    fn follow(&mut self, c: &Core) -> R<()> {
        let p = &self.provider;
        let id = c.current(p).map(|a| a.id);
        match c.active_profile(p) {
            Some(n) if n == self.active && self.members.get(&n) == id.as_ref() => Ok(()),
            Some(n) if id.is_some() && self.members.get(&n) == id.as_ref() => {
                self.original = n.clone();
                self.active = n;
                self.checked_at = 0;
                Ok(())
            }
            _ => Err(fail(
                "outside",
                "Đang dùng tài khoản ngoài nhóm. / The current account is outside the group.",
            )),
        }
    }
    /// Số liệu trong file phiên đọc miễn phí mỗi lượt; chỉ gọi Codex khi đã lâu chưa hỏi hoặc sắp hết.
    fn due(&self, c: &Core) -> bool {
        if now() - self.checked_at >= CHECK_EVERY {
            return true;
        }
        c.pull_codex_usage(&self.active, true);
        c.limited_age("codex", &self.active).is_some()
            || c.read_usage("codex", &self.active)
                .and_then(|u| u.max_pct())
                .is_none_or(|n| n >= BUSY_PCT)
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
            && x.health.state != "relogin"
            && x.limited.is_none()
    }
    pub fn advance(&mut self, c: &Core) -> R<String> {
        self.advance_while(c, || true)
    }
    pub fn advance_while(&mut self, c: &Core, running: impl Fn() -> bool) -> R<String> {
        self.check(c)?;
        let next = self.pick(c, None, 100.)?;
        self.apply(c, &next, "quota", running)
    }
    pub fn preview(&self, c: &Core) -> R<String> {
        Ok(self.pick(c, None, 100.)?.name)
    }
    pub fn provider(&self) -> &str {
        &self.provider
    }
    /// Một lượt theo dõi nền, chỉ cho Codex: hạn mức Gemini không đọc được nếu không gọi thẳng dịch vụ của Google, mà điều khoản của họ cấm.
    pub fn monitor(&mut self, c: &Core, running: impl Fn() -> bool) -> R<Option<String>> {
        if self.provider != "codex" {
            return Err(fail("badProvider", "Codex"));
        }
        self.follow(c)?;
        if self.due(c) {
            let full = self.exhausted(c)?;
            self.checked_at = now();
            let near = self.early
                && c.read_usage("codex", &self.active)
                    .and_then(|u| u.max_pct())
                    .is_some_and(|n| n >= NEAR);
            if full || near {
                // Đã hết hẳn thì nhận cả tài khoản chỉ còn chút ít; chuyển sớm thì nơi đến phải còn trên 5%.
                let next = self.pick(c, None, if full { 100. } else { NEAR })?;
                return self
                    .apply(c, &next, if full { "quota" } else { "early" }, running)
                    .map(Some);
            }
        }
        if self.return_home && self.original != self.active && self.home_ready(c) {
            self.home_at = now();
            let max = if self.early { NEAR } else { 100. };
            if let Ok(next) = self.pick(c, Some(&self.original), max) {
                return self.apply(c, &next, "reset", running).map(Some);
            }
        }
        Ok(None)
    }
    /// Tài khoản gốc còn khung chưa tới giờ reset mà đã gần hết thì khỏi hỏi lại.
    fn home_ready(&self, c: &Core) -> bool {
        now() - self.home_at >= CHECK_EVERY
            && c.limited_age("codex", &self.original).is_none()
            && !c
                .read_usage("codex", &self.original)
                .and_then(|u| u.max_pct())
                .is_some_and(|n| n >= if self.early { NEAR } else { 100. })
    }
    /// max: tài khoản nhận phải đang dùng dưới mức này (%). Thứ tự chọn giống mọi nơi khác trong ứng dụng.
    fn pick(&self, c: &Core, target: Option<&str>, max: f64) -> R<Entry> {
        self.check(c)?;
        let p = &self.provider;
        let mut confirmed = HashSet::new();
        let mut trouble = None;
        if p == "codex" {
            for x in c
                .list(p)?
                .iter()
                .filter(|x| self.eligible(x) && target.is_none_or(|n| n == x.name))
            {
                match c.codex_permission(&x.name) {
                    Ok(None | Some(true)) => {
                        confirmed.insert(x.name.clone());
                    }
                    Ok(Some(false)) => {}
                    Err(e) if matches!(e.code.as_str(), "signin" | "mismatch" | "unsupported") => {}
                    Err(e) => trouble = Some(e),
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
                    && (p != "codex" || confirmed.contains(&x.name) && fresh_capacity(x, t, max))
            })
            .collect();
        rows.sort_by(usage::order);
        rows.into_iter().next().ok_or_else(|| {
            trouble.unwrap_or_else(|| {
                fail(
                    "noBackup",
                    "Không còn tài khoản dự phòng phù hợp. / No eligible backup.",
                )
            })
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
        // Chuyển sớm hay quay về thì tài khoản cũ vẫn còn dùng được: không ghi là hết hạn mức.
        if reason == "quota" {
            let _ = c.mark_limited(p, &self.active);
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
        self.checked_at = 0;
        Ok(self.active.clone())
    }
}
