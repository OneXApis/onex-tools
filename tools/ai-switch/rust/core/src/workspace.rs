//! Dự án đã lưu: thư mục, tài khoản và tuỳ chọn để mở đúng trong một phiên riêng.
use super::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Mutex;
static LOCK: Mutex<()> = Mutex::new(());
fn invalid(vi: &str, en: &str) -> Fail {
    fail("project", format!("{vi} / {en}"))
}
fn id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
}
fn bad_name() -> Fail {
    invalid(
        "Tên dự án gồm chữ không dấu, số, dấu chấm, gạch ngang hoặc gạch dưới, tối đa 64 ký tự.",
        "Use letters, digits, dots, hyphens or underscores, up to 64 characters.",
    )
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
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Data {
    workspaces: BTreeMap<String, Workspace>,
    /// Mục của bản thử trước (chi phí, báo cáo nhóm): không dùng nữa nhưng giữ nguyên trong file.
    #[serde(flatten)]
    other: Map<String, Value>,
}
impl Workspace {
    fn check(&self) -> R<()> {
        let claude = self.provider == "claude";
        if !matches!(self.provider.as_str(), "claude" | "codex") {
            return Err(invalid("Chỉ hỗ trợ Claude Code và Codex.", "Only Claude Code and Codex are supported."));
        }
        if !Path::new(&self.dir).is_absolute() || !Path::new(&self.dir).is_dir() {
            return Err(invalid("Không tìm thấy thư mục dự án. Hãy chọn lại.", "Project folder not found. Choose it again."));
        }
        if !self.model.is_empty() && !id(&self.model) {
            return Err(invalid("Tên model không hợp lệ.", "Invalid model name."));
        }
        if self.mcp.iter().any(|(k, v)| !id(k) || !endpoint(v)) {
            return Err(invalid(
                "Mỗi máy chủ MCP cần tên không dấu và địa chỉ https://, không kèm mật khẩu hay tham số.",
                "Each MCP server needs a plain name and an https:// address without credentials or query.",
            ));
        }
        let only_claude = self.standard || !self.skills.is_empty() || !self.mcp.is_empty() || !self.endpoint.is_empty();
        if (!claude && only_claude) || self.skills.iter().any(|s| !id(s)) {
            return Err(invalid("OneX Standard, MCP và API riêng chỉ dùng với Claude Code.", "OneX Standard, MCP and custom API work with Claude Code only."));
        }
        if self.endpoint.is_empty() {
            if self.profile != "@best" && !id(&self.profile) {
                return Err(invalid("Hãy chọn tài khoản.", "Choose an account."));
            }
            if !self.key_env.is_empty() {
                return Err(invalid("Có tên biến khoá thì cần điền cả địa chỉ API.", "A key variable also needs the API address."));
            }
        } else if !endpoint(&self.endpoint)
            || !self.profile.is_empty()
            || !Regex::new("^AISW_[A-Z0-9_]{1,48}_KEY$")
                .unwrap()
                .is_match(&self.key_env)
        {
            return Err(invalid(
                "API riêng cần địa chỉ https:// và tên biến dạng AISW_TEAM_KEY.",
                "A custom API needs an https:// address and a variable name such as AISW_TEAM_KEY.",
            ));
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
    /// value rỗng (null) thì xoá.
    pub fn project_save(&self, key: &str, value: Value) -> R<()> {
        let _guard = LOCK.lock().map_err(|_| fail("busy", "Đang bận. / Busy."))?;
        if !id(key) {
            return Err(bad_name());
        }
        let mut d = self.data()?;
        if value.is_null() {
            d.workspaces.remove(key);
        } else {
            let w: Workspace = serde_json::from_value(value)
                .map_err(|_| invalid("Dữ liệu dự án không đúng định dạng.", "Invalid project data."))?;
            w.check()?;
            d.workspaces.insert(key.into(), w);
        }
        write_atomic(
            &self.data_dir().join("workspace.json"),
            &serde_json::to_vec(&d)?,
        )
    }
    /// Dự án đã lưu kèm danh sách tài khoản chọn được (không có email). best: tài khoản nên dùng lúc này, cùng cách chọn với danh sách chính.
    pub fn projects(&self, providers: &[String]) -> R<Value> {
        let mut d = self.data()?;
        let mut rows = vec![];
        for p in providers.iter().filter(|p| *p != "gemini") {
            let best = self.next_account(p, &[])?;
            for e in self.list(p)? {
                rows.push(json!({"provider":p,"name":e.name,"best":best.as_deref()==Some(e.name.as_str()),"limited":e.limited.is_some(),"relogin":e.health.state=="relogin"}));
            }
        }
        d.workspaces.retain(|_, w| providers.contains(&w.provider));
        let plugin = self.plugin();
        let registry: Vec<_> = fs::read_dir(plugin.join("repos"))
            .into_iter().flatten().flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .filter_map(|s|s.strip_suffix(".json").map(String::from))
            .filter(|s| id(s))
            .collect();
        let mut skills: Vec<_> = fs::read_dir(plugin.join("skills"))
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.path().join("SKILL.md").is_file())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|s| id(s))
            .collect();
        skills.sort();
        Ok(
            json!({"projects":d.workspaces,"accounts":rows,"standard":plugin.join(".claude-plugin/plugin.json").is_file(),"skills":skills,"registry":registry,"providers":providers}),
        )
    }
    pub fn project_launch(
        &self,
        key: &str,
    ) -> R<(Workspace, Vec<String>, HashMap<String, String>)> {
        if !id(key) {
            return Err(bad_name());
        }
        let mut w = self.data()?.workspaces.remove(key).ok_or_else(|| fail("noProject", format!("Không có dự án '{key}'. / No project named '{key}'.")))?;
        w.check()?;
        if w.profile == "@best" {
            w.profile = self.next_account(&w.provider, &[])?.ok_or_else(|| {
                fail(
                    "noAccount",
                    "Không còn tài khoản nào dùng được lúc này. / No usable account right now.",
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
                return Err(fail("standard", "Không tìm thấy OneX Standard trên máy. / OneX Standard was not found on this computer."));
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
                    .ok_or_else(|| fail("badProvider", "Claude / Codex"))?
                    .into(),
                side.to_string_lossy().into_owned(),
            );
        } else {
            let k = env
                .get(&w.key_env)
                .filter(|s| !s.is_empty())
                .cloned()
                .ok_or_else(|| fail("missingKey", format!("Máy chưa có biến môi trường {}. / Environment variable {} is not set.", w.key_env, w.key_env)))?;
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
