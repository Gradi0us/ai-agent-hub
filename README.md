# Vigil — AI Agent Hub

[![Ủng hộ trên Ko-fi](https://img.shields.io/badge/Ko--fi-Ủng%20hộ-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/gradi0us)


Dashboard for Claude Code, Codex (ChatGPT), Gemini CLI sessions across projects: status, tasks, files and .md they produce. Dashboard data comes from local logs.

## Codex CLI accounts

1. Install Codex CLI and make sure `codex` is on the VS Code terminal's PATH.
2. Open **AI Agent Hub: Codex CLI Accounts** from the Command Palette or use the account icon in **Projects & Sessions**.
3. Click **Sign in on the web** in an empty slot. Codex opens the ChatGPT sign-in page, where you can choose **Continue with Google**.
4. The panel shows five slots and updates when Codex saves credentials. The existing default CLI account appears in the first free slot, or alongside the five slots if they are already occupied. Managed accounts can open Codex, sign out, or retry sign-in.

Vigil checks signed-in Codex accounts about every 30 seconds while its extension is active. For terminals launched or resumed through Vigil, it switches to an account with confirmed quota when either the 5-hour or weekly threshold is reached. The thresholds default to 99% and can be changed in **Rotation settings**. If all accounts are at a threshold or available quota cannot be confirmed, Vigil shows a notification with a link to those settings.

Use **Switch account** on the dashboard or account panel to choose another account manually. Both manual and automatic switching open a new terminal in the current project. The previous terminal keeps its conversation.

Each managed profile has its own `CODEX_HOME` under Vigil's local VS Code storage. Codex stores its credentials in that profile's `auth.json`. Vigil reads session logs and resumes managed sessions in their original profile. The account panel and dashboard request quota separately for each signed-in account, including the default CLI profile.


## Screenshots

**Overview:** agents working now, quota, and sessions that need a reply.
![Overview](media/screenshots/overview.png)

**Projects:** each repo with its agents, tasks and recent activity.
![Projects](media/screenshots/projects.png)

**Usage:** tokens and cost per agent over the last 14 days.
![Usage](media/screenshots/usage.png)

**Quick panel:** a compact view at the bottom of VS Code.
![Quick panel](media/screenshots/quick-panel.png)

**Needs your reply:** sessions waiting for you.
![Needs your reply](media/screenshots/needs-reply.png)

## Ủng hộ

Nếu extension hữu ích, bạn có thể mời tác giả ly cà phê tại [ko-fi.com/gradi0us](https://ko-fi.com/gradi0us) ☕

> Không liên kết với Anthropic, OpenAI hay Google. Bảng điều khiển đọc log trên máy. Codex CLI xử lý đăng nhập và lưu thông tin xác thực.

