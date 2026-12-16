-- Không cho xoá đơn giá đã được dùng trong bảng khối lượng, kể cả khi dùng trong phần tách VL/NC/Máy (cost_parts).
-- (price_item_id trực tiếp đã có khoá ngoại chặn.) Kiểm tra ở CSDL nên không phụ thuộc quyền xem dự án của người xoá.
create or replace function prevent_used_price_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from boq_lines
             where cost_parts @> jsonb_build_array(jsonb_build_object('price_item_id', old.id::text))) then
    raise exception 'Đơn giá này đã dùng trong bảng khối lượng, không xoá được. Hãy đặt ngày hết hạn.'
      using errcode = '23503';
  end if;
  return old;
end $$;

drop trigger if exists price_items_delete_guard on price_items;
create trigger price_items_delete_guard before delete on price_items
  for each row execute function prevent_used_price_delete();
