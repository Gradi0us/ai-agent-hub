import * as vscode from 'vscode';

export function getLang(): 'en' | 'vi' {
  const language = vscode.workspace.getConfiguration('aiAgentHub').get<string>('language', 'auto');
  if (language === 'en' || language === 'vi') return language;
  return vscode.env.language.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

export const getLocale = () => getLang() === 'vi' ? 'vi-VN' : 'en-US';

const messages = {
  codexSelectAccount: ["Choose a Codex CLI account", "Chọn tài khoản Codex CLI"],
  codexAddAccount: ["Add ChatGPT account", "Thêm tài khoản ChatGPT"],
  codexDefaultAccount: ["Default CLI account", "Tài khoản CLI mặc định"],
  codexAllAtThreshold: ["All signed-in Codex accounts have reached a switch threshold or exhausted their quota. Adjust the thresholds or wait for quota to reset.", "Tất cả tài khoản Codex đã đăng nhập đều chạm ngưỡng chuyển hoặc hết quota. Bạn có thể chỉnh ngưỡng hoặc chờ quota đặt lại."],
  codexQuickSwitch: ["Switch Codex account", "Đổi nhanh tài khoản Codex"],
  codexActiveAccount: ["In use", "Đang dùng"],
  codexTerminalExited: ["The Codex terminal exited with code {code}. Check its terminal output and retry the switch.", "Terminal Codex đã thoát với mã {code}. Hãy xem đầu ra terminal rồi thử đổi lại."],
  codexSwitchRequiresLogin: ["This account is no longer signed in. Sign in again before switching.", "Tài khoản này đã đăng xuất. Hãy đăng nhập lại trước khi đổi."],
  codexPromoted: ["Default Codex account is now {email}. Plain `codex` and Codex extensions use it from the next run.", "Tài khoản Codex mặc định giờ là {email}. `codex` và extension Codex sẽ dùng tài khoản này từ lần chạy tiếp theo."],
  codexNoSwitchAccount: ["No other signed-in Codex account is available to select.", "Chưa có tài khoản Codex khác đã đăng nhập để chọn."],
  codexRotationSettings: ["Rotation settings", "Cài đặt tự đổi"],
  codexRotationUnverified: ["This account reached a switch threshold. No other signed-in account currently reports enough quota.", "Tài khoản này đã chạm ngưỡng chuyển. Chưa xác nhận được tài khoản khác còn đủ quota."],
  codexSignedIn: ["Signed in", "Đã đăng nhập"],
  codexSignedOut: ["Sign-in required", "Cần đăng nhập"],
  codexAccountEmail: ["Enter an email to label this profile. Choose the same account in the browser.", "Nhập email để đặt tên hồ sơ. Hãy chọn đúng tài khoản đó trong trình duyệt."],
  codexInvalidEmail: ["Enter a valid email address.", "Nhập địa chỉ email hợp lệ."],
  codexOpen: ["Open Codex CLI", "Mở Codex CLI"],
  codexLogin: ["Sign in with ChatGPT", "Đăng nhập bằng ChatGPT"],
  codexStatus: ["Check sign-in status", "Kiểm tra trạng thái đăng nhập"],
  codexLogout: ["Sign out", "Đăng xuất"],
  codexRemove: ["Remove from account list", "Xóa khỏi danh sách"],
  codexRemoveSignedIn: ["Sign out of this profile before removing it.", "Hãy đăng xuất khỏi hồ sơ trước khi xóa khỏi danh sách."],
  codexAccountLimit: ["You can save up to {count} accounts. Remove one to add another.", "Bạn có thể lưu tối đa {count} tài khoản. Hãy xóa một tài khoản khỏi danh sách trước khi thêm."],
  codexSwitched: ["Codex started a new session with {email}. Your previous terminal is still open.", "Codex đã bắt đầu phiên mới với {email}. Terminal trước đó vẫn mở."],
  codexShowNewTerminal: ["Show new terminal", "Hiện terminal mới"],
  codexNoQuota: ["This account is out of quota. No other signed-in account currently reports available quota.", "Tài khoản này đã hết quota. Hiện chưa xác nhận được tài khoản đã đăng nhập nào khác còn quota."],
  codexAccountError: ["Could not open Codex account: {error}", "Không thể mở tài khoản Codex: {error}"],
  waitingNotice: ["{agent} is waiting for you: {title}", "{agent} đang chờ bạn: {title}"],
  open: ["Open", "Mở"],
  scanning: ["AI Agent Hub: scanning…", "AI Agent Hub: đang quét…"],
  chooseExport: ["Select conversations.json from a ChatGPT export", "Chọn conversations.json từ bản xuất ChatGPT"],
  imported: ["Imported {count} ChatGPT conversations.", "Đã nhập {count} cuộc trò chuyện ChatGPT."],
  openFailed: ["Could not open file: {path}", "Không mở được tệp: {path}"],
  readFailed: ["Could not read the file.", "Không đọc được tệp."],
  resumeUnsupported: ["This session does not support resuming.", "Phiên này không hỗ trợ tiếp tục."],
  buildWebview: ["The webview has not been built. Run {command}.", "Giao diện web chưa được dựng. Chạy {command}."],
  resetMinutes: ["Resets in {minutes}m", "Đặt lại sau {minutes}p"],
  resetHours: ["Resets in {hours}h{minutes}", "Đặt lại sau {hours}g{minutes}"],
  resetDays: ["Resets in {days}d", "Đặt lại sau {days} ngày"],
  tooltip: ["AI Agent Hub — {running} running · {waiting} waiting for you · click to open Quick View", "AI Agent Hub — {running} đang chạy · {waiting} chờ bạn · bấm để mở bảng xem nhanh"],
  quota: ["Quota", "Hạn mức"],
  estimated: ["{tokens} tokens (estimated)", "{tokens} token (ước tính)"],
  recorded: ["{tokens} recorded tokens", "{tokens} token ghi nhận"],
  plan: ["{plan} plan", "gói {plan}"],
  waiting: ["Waiting for you", "Chờ bạn"],
  running: ["Running", "Đang chạy"],
  idle: ["Idle", "Đang rảnh"],
  ended: ["Ended", "Đã kết thúc"],
  error: ["Error", "Lỗi"],
  recent: ["Recent", "Gần đây"],
  openDashboard: ["Open Dashboard", "Mở bảng điều khiển"],
  quickView: ["AI Agent Hub — Quick View", "AI Agent Hub — Xem nhanh"],
  chooseSession: ["Select a session to view its details", "Chọn phiên để mở chi tiết"],
  justNow: ["just now", "vừa xong"],
  tokens: ["{count} tokens", "{count} token"],
  events: ["{count} events", "{count} sự kiện"],
  sessions: ["{count} sessions", "{count} phiên"],
  live: ["{count} live", "{count} đang hoạt động"],
  untitled: ["Untitled", "Không tiêu đề"],
  quotaFiveHours: ["5 hours", "5 giờ"],
  quotaSevenDays: ["7 days", "7 ngày"],
  quotaPrimary: ["Primary", "Chính"],
  quotaSecondary: ["Secondary", "Phụ"],
  quotaReached: ["Limit reached: {type}", "Đã chạm giới hạn: {type}"],
  quotaClaude: ["Claude Code does not save quota percentages to disk. This is token usage excluding cache reads. Use /usage for exact percentages.", "Claude Code không lưu % hạn mức ra tệp. Đây là số token đã dùng, không tính lượt đọc bộ nhớ đệm. Dùng /usage để xem tỷ lệ chính xác."],
  quotaGemini: ["Gemini CLI does not save quota data to disk. This is token usage.", "Gemini CLI không lưu hạn mức ra tệp. Đây là số token đã dùng."],
  quotaClaudeOfficial: ["Official figures from Claude Code (statusLine).", "Số liệu chính thức từ Claude Code (statusLine)."],
};

export function t(key: keyof typeof messages, vars: Record<string, string | number> = {}): string {
  const message = messages[key][getLang() === 'vi' ? 1 : 0];
  return message.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = vars[name];
    return typeof value === 'number' ? value.toLocaleString(getLocale()) : value ?? placeholder;
  });
}
