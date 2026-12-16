export const STEP_STATUS: Record<string, { label: string; cls: string }> = {
  not_started: { label: "Chưa bắt đầu", cls: "bg-stone-100 text-stone-600" },
  in_progress: { label: "Đang làm", cls: "bg-blue-50 text-blue-800" },
  waiting_info: { label: "Chờ thông tin", cls: "bg-amber-50 text-amber-800" },
  waiting_approval: { label: "Chờ duyệt", cls: "bg-violet-50 text-violet-800" },
  completed: { label: "Hoàn thành", cls: "bg-green-50 text-green-800" },
  rejected: { label: "Bị từ chối", cls: "bg-red-50 text-red-800" },
  needs_revision: { label: "Cần sửa", cls: "bg-orange-50 text-orange-800" },
};

export const BUILDING_TYPES: Record<string, string> = {
  nha_pho: "Nhà phố",
  biet_thu: "Biệt thự",
  nha_vuon: "Nhà vườn",
  khac: "Khác",
};

// Phải khớp với step_transition_allowed() trong database
export const NEXT_ACTIONS: Record<string, { to: string; label: string }[]> = {
  not_started: [{ to: "in_progress", label: "Bắt đầu" }],
  in_progress: [
    { to: "waiting_info", label: "Chờ thông tin" },
    { to: "completed", label: "Hoàn thành" },
  ],
  waiting_info: [{ to: "in_progress", label: "Tiếp tục" }],
  rejected: [{ to: "needs_revision", label: "Nhận sửa" }],
  needs_revision: [{ to: "in_progress", label: "Bắt đầu sửa" }],
  completed: [{ to: "needs_revision", label: "Mở lại" }],
};

export function friendlyDbError(message: string) {
  // Lỗi nghiệp vụ từ hàm SQL đã là tiếng Việt; lỗi hệ thống thì rút gọn
  if (/row-level security/i.test(message)) return "Bạn không có quyền thực hiện thao tác này.";
  if (/duplicate key/i.test(message)) return "Dữ liệu bị trùng.";
  // Đổi mã trạng thái (vd. not_started) trong thông báo SQL sang tiếng Việt
  return message.replace(/\b(not_started|in_progress|waiting_info|waiting_approval|completed|rejected|needs_revision)\b/g, (c) => STEP_STATUS[c]?.label ?? c);
}

export const PRICE_CATEGORIES: Record<string, string> = {
  vat_lieu: "Vật liệu",
  nhan_cong: "Nhân công",
  may_thi_cong: "Máy thi công",
  thiet_bi: "Thiết bị",
  van_chuyen: "Vận chuyển",
  khac: "Khác",
};

export const vnd = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : new Intl.NumberFormat("vi-VN").format(Math.round(n));

/** Ngày hôm nay theo giờ Việt Nam, dạng YYYY-MM-DD (máy chủ chạy UTC). */
export const todayVN = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
