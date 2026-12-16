-- =====================================================================
-- Migration 7: phân tích đơn giá theo thành phần Vật liệu / Nhân công / Máy
-- Mỗi dòng khối lượng có thể gồm nhiều thành phần lấy từ thư viện đơn giá,
-- mỗi thành phần có hệ số hao phí (định mức) cho 1 đơn vị của dòng.
-- cost_parts: [{"kind":"vl|nc|may","price_item_id":uuid,"name":..,"unit":..,
--               "coef":n,"unit_price":n,"source":..}]  (giá chụp lại tại thời điểm chọn)
-- unit_price của dòng = Σ coef × unit_price (máy chủ tính khi lưu).
-- =====================================================================
alter table boq_lines
  add column cost_parts jsonb not null default '[]'::jsonb
    check (jsonb_typeof(cost_parts) = 'array' and jsonb_array_length(cost_parts) <= 30),
  add column norm_source text;   -- nguồn định mức hao phí (vd. Định mức 12/2021/TT-BXD mã AE.22214, hoặc định mức nội bộ)
