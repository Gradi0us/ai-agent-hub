import * as vscode from 'vscode';

export function getLang(): 'en' | 'vi' {
  const language = vscode.workspace.getConfiguration('aiAgentHub').get<string>('language', 'auto');
  if (language === 'en' || language === 'vi') return language;
  return vscode.env.language.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

export const getLocale = () => getLang() === 'vi' ? 'vi-VN' : 'en-US';

const messages = {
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
