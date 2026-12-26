---
name: smooth-ui
description: |
  SmoothUI & Design-Engineering polish skill (inspired by educlopez/smoothui and jakubkrehel/better-ui + better-motion).
  Enforces concentric border-radius math, layered specular shadows instead of harsh borders,
  interruptible GPU-composited transitions, exact press/enter/exit scales, sliding indicators,
  hover pointer gating, and scroll containment.

  Relevant when:
    - Polishing UI surfaces, floating glass HUDs, drawers, modals, tabs, and buttons.
    - Eliminating janky keyframes, harsh borders, inconsistent radii, or generic "AI flat boxes".
    - Crafting tactile, Apple/Linear/SmoothUI-grade micro-interactions without heavy runtime bloat.
---

# Smooth UI: Tactile Craft & Motion Engineering

Skill này mã hóa các nguyên tắc hoàn thiện bề mặt (*surface polish*) và chuyển động tinh tế (*motion craft*) chuẩn SmoothUI & Design Engineering để mọi giao diện đạt cảm giác mượt, sang, có chiều sâu và phản hồi vật lý tức thì.

---

## 1. Toán Học Bo Góc Đồng Tâm (Concentric Border Radius)

Mọi bề mặt lồng nhau có khoảng đệm đều phải tuân thủ công thức:

```text
outer_radius = inner_radius + padding (+ border_width)
```

- Floating Dock (`padding: 5px`, nút con `11px`) → khung ngoài `16px`.
- Top Floating Pill (`padding: 5px`, nút con `9px`) → khung ngoài `14px`.
- Segmented Tabs (`padding: 3px`, tab con `8px`) → khung ngoài `11px`.
- Drawer / Modal (`padding: 16px`, card con `12px`) → khung ngoài `20px` (khi padding lớn tách thành lớp độc lập).

---

## 2. Đổ Bóng Phân Lớp Thay Vì Viền Cứng (Layered Specular Elevation)

- **Chiều sâu dùng `box-shadow` trong suốt nhiều lớp**, giữ viền cứng chỉ cho đường chia (`divider`), ô input cần tương phản 3:1 và trạng thái `selected`.
- Luôn đặt `border: 1px solid transparent` dưới shadow-ring để giữ biên trong chế độ `forced-colors`.
- Công thức **Frosted Glass Floating Surface (Light Mode)**:

```css
background: rgba(255, 255, 255, 0.82);
backdrop-filter: blur(20px) saturate(180%);
border: 1px solid transparent;
box-shadow:
  0 0 0 1px rgba(22, 41, 61, 0.06),
  inset 0 1px 0 rgba(255, 255, 255, 0.92),
  0 4px 12px -2px rgba(22, 41, 61, 0.07),
  0 16px 36px -8px rgba(22, 41, 61, 0.11);
```

---

## 3. Quy Luật Chuyển Động Mượt (Motion & Easing Physics)

1. **Tuyệt đối KHÔNG dùng `transition: all`**: luôn khai báo tường minh các thuộc tính GPU-composited (`transform`, `opacity`, `background-color`, `color`, `box-shadow`).
2. **Interruptible Transitions thay vì Keyframes** cho mọi trạng thái mở/đóng (drawer, popover, command palette): giữ host mounted với `data-open="true" | "false"` + thuộc tính `inert` khi đóng để người dùng bấm đảo chiều giữa chừng vẫn mượt không giật.
3. **Thời lượng theo kích thước (Enter > Exit)**:
   - Tooltip / micro-control: enter `150ms`, exit `110ms`.
   - Menu / popover / palette: enter `220ms`, exit `140ms`.
   - Side drawer / sheet: enter `320ms`, exit `180ms`.
   - Đường cong mặc định thay thế spring trong CSS: `cubic-bezier(0.2, 0, 0, 1)` (không overshoot thô).
4. **Scale & Distance chuẩn**:
   - Press feedback: `:not(:disabled):active { transform: scale(0.96); }` + `-webkit-tap-highlight-color: transparent`.
   - Không bao giờ scale vào từ `scale(0)` — tooltip/popover từ `0.96`, modal/drawer từ `0.985`, exit về `0.99`.
   - Khoảng di chuyển nhỏ có chủ đích: `4px` cho chuyển đổi nội dung, `12px–20px` cho drawer/popover.
   - Đặt `transform-origin` hướng về nút kích hoạt (ví dụ `bottom center` cho popover mở lên từ Dock).

---

## 4. Micro-Interactions & Chi Tiết 10% Cuối

- **Sliding Tab Indicator**: thanh chọn tab trượt mượt bằng `transform: translateX(...)` thay vì nhảy màu đột ngột.
- **Căn quang học (Optical Alignment)**: nút có icon bên trái giảm `2px` padding ở cạnh icon (`padding: 0 12px 0 10px`); đồng nhất nét icon (`1.65px`) khớp độ đậm chữ `500–600`, dùng `currentColor`.
- **Hover Gating**: bọc mọi luật `:hover` trong `@media (hover: hover)` để không bị dính hover trên cảm ứng.
- **Khóa cuộn overlay**: đặt `overscroll-behavior: contain` trên mọi drawer, modal, danh sách cuộn.
- **Reduced Motion**: dưới `@media (prefers-reduced-motion: reduce)`, giữ cross-fade opacity tinh tế thay vì chuyển động trượt/phóng lớn.

---

## 5. Checklist Rà Soát Trước Khi Giao

- [ ] Không còn `transition: all` trong CSS.
- [ ] Mọi bề mặt lồng nhau đạt tỷ lệ bo góc đồng tâm.
- [ ] Drawer, popover, palette có cả enter lẫn exit mượt (interruptible) và `overscroll-behavior: contain`.
- [ ] Mọi nút tương tác có press scale `0.96` (`:not(:disabled):active`) và hover nằm trong `@media (hover: hover)`.
- [ ] Tab có sliding indicator mượt; số liệu dùng `tabular-nums`.
