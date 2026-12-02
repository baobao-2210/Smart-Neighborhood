# KẾ HOẠCH TRIỂN KHAI: AI PHẢN ÁNH SỰ CỐ & QUẢN LÝ XỬ LÝ MINH BẠCH

- Ngày lập: 02/12/2026
- Phạm vi: Module Bảng tin (Feed) + Phản ánh (Reports) + Thông báo + AI Gemini
- Workspace: `d:\HKDN_MOBLIEAPP\menager_small`

---

## 1. Kiến trúc hiện tại (kết quả audit P00)

| Thành phần | Hiện trạng |
| :--- | :--- |
| Monorepo | `pnpm` workspace: `apps/backend`, `apps/mobile`, `packages/shared` |
| Backend | NestJS 10, Prisma 5.22, PostgreSQL. Global guards: `ThrottlerGuard`, `JwtAuthGuard`, `RolesGuard`, `NeighborhoodScopeGuard` |
| Đồng bộ DB | Không có thư mục migration — schema được đồng bộ bằng `prisma db push` |
| Mobile | Expo SDK 58, Expo Router (4 tab: Bảng tin, Trò chuyện, Thông báo, Cá nhân), TanStack Query, Zustand, `expo-secure-store` |
| Realtime | Socket.IO namespace `/ws/feed` (`FeedGateway`): room `neighborhood:*`, `user:*`, `officers:*`. Event `notification.new` cho banner trong app |
| Upload | `POST /api/v1/upload` (Multer, lưu `uploads/`, trả `/uploads/<uuid>.<ext>`), phục vụ tĩnh `/uploads` |
| Vai trò | `SUPER_ADMIN`, `LEADER`, `STAFF`, `RESIDENT` (enum Prisma + `@todanpho/shared`) |
| Stitch | Project `15749099382889688163` "Smart Neighborhood Mobile App" — theme "Espresso Dark & Vibrant" (đã map vào `apps/mobile/src/constants/theme.ts`). Có màn "Bảng tin", "Tạo bài viết & Phản ánh", "Thông báo", "Chi tiết thông báo", "Trò chuyện", "Cá nhân", "Hộ gia đình". **Không có** màn thiết kế riêng cho AI Camera, chi tiết phản ánh/timeline, bảng điều khiển xử lý |

### 1.1. Chức năng đã có
- `Post` (type `NORMAL`/`INCIDENT`) + `Report` liên kết 1-1 qua `Report.postId` (unique) → mỗi phản ánh chỉ có một Post.
- `ReportStatusHistory` (from/to/note/người thực hiện).
- API `api/v1/reports`: list, create, detail, `accept`, `assign`, `status` (bảng chuyển trạng thái đơn giản 6 trạng thái).
- API `api/v1/posts/ai-assist`: gọi Gemini (key ở backend `.env`) nhưng **đang `@Public()`**, kết quả không được validate, có fallback sinh "vấn đề" giả khi AI lỗi.
- Phản ánh riêng tư: lọc ở backend cho danh sách/chi tiết.
- Thông báo cá nhân (`Notification`) + realtime banner.

### 1.2. Lỗ hổng / thiếu sót phát hiện
1. AI endpoint public, không validate output, trả dữ liệu giả khi lỗi → vi phạm nguyên tắc "không mock, không tin output AI".
2. Không có trạng thái `ASSIGNED`, `WAITING_EXTERNAL`, `REOPENED`, `CLOSED`; không kiểm tra người được phân công / lý do bắt buộc.
3. Cán bộ có thể chuyển `RESOLVED` trực tiếp, không có bước xác nhận kết quả.
4. Không lưu bằng chứng xử lý, lịch sử phân công, đơn vị phối hợp, mốc thời gian (tiếp nhận/hoàn thành).
5. Mã phản ánh sinh ngẫu nhiên (`PA-2026-xxxx`) có thể trùng, không tuần tự.
6. `mediaUrls` chấp nhận `file://` từ thiết bị → ảnh không xem được ở máy khác.
7. Không có SLA, cảnh báo quá hạn, thống kê minh bạch.
8. Màn tạo bài viết hiện tại chỉ còn luồng phản ánh (bài viết thường bị mất ở lần chỉnh trước) → cần khôi phục.

---

## 2. Chức năng cần bổ sung

| Giai đoạn | Nội dung |
| :--- | :--- |
| P01 | Mở rộng schema (additive), state machine workflow, mã `SC-YYYY-NNNNN` tuần tự |
| P02 | `AiIncidentAnalysisService` (Gemini Vision) + validator output + API `api/v1/ai/incidents/*` có xác thực |
| P03–P04 | Mobile: AI Camera wizard (chụp → xem lại/chụp lại → gửi AI → chọn/bỏ chọn vấn đề → AI soạn → sửa → xác nhận vị trí & công khai/riêng tư → xem trước → xác nhận gửi). Khôi phục composer bài viết thường |
| P05–P07 | Backend workflow: tiếp nhận, phân công, nhận nhiệm vụ, tiến độ, chờ đơn vị ngoài, báo hoàn thành (bằng chứng), xác nhận đóng, mở lại, từ chối, đính chính, điều chỉnh phân loại |
| P08 | Notification + Socket.IO đúng người (`incident.*`, `notification.new`), không lộ phản ánh riêng tư |
| P09 | SLA cấu hình theo tổ dân phố/danh mục/mức độ, quét quá hạn định kỳ, lịch sử nhắc nhở, thống kê từ DB |
| P10 | Unit test + E2E test API với DB thật, typecheck, build |

---

## 3. Database changes (chỉ bổ sung, không phá dữ liệu)

Tái sử dụng `Report` làm **Incident**, `ReportStatusHistory` làm **IncidentHistory** để không tạo model trùng.

### 3.1. Enum
- `ReportStatus` thêm: `ASSIGNED`, `WAITING_EXTERNAL`, `REOPENED`, `CLOSED`.
- `ReportCategory` thêm: `ROAD` (mặt đường/ổ gà), `DRAINAGE` (cống/ngập), `TREE` (cây xanh). Giữ `INFRASTRUCTURE` = hạ tầng công cộng khác.
- Mới `IncidentEvidenceKind`: `INITIAL`, `PROGRESS`, `RESULT`, `RECHECK`.
- Mới `IncidentHistoryKind`: `STATUS`, `ASSIGNMENT`, `PROGRESS`, `EVIDENCE`, `REMINDER`, `CORRECTION`, `CLASSIFICATION`.

### 3.2. `Report` (cột mới, đều nullable / có default)
`acceptedById`, `acceptedAt`, `assignedAt`, `resolvedAt`, `closedAt`, `externalUnit`, `rejectionReason`, `lastActivityAt`, `nextDueAt`, `nextDueType`, `aiAnalysis (Json)`, `residentRating`, `residentFeedback`.

### 3.3. `ReportStatusHistory` (cột mới)
`kind IncidentHistoryKind @default(STATUS)`, `attachmentUrls String[] @default([])`, `metadata Json?`.
Không có API sửa/xóa lịch sử. Sửa sai = bản ghi `CORRECTION` mới.

### 3.4. Model mới
- `ReportAssignment` (IncidentAssignment): `reportId`, `assigneeId`, `assignedById`, `note`, `assignedAt`, `acknowledgedAt`, `endedAt`.
- `ReportEvidence` (IncidentEvidence): `reportId`, `uploaderId`, `kind`, `url`, `note`, `createdAt`.
- `IncidentSlaConfig`: `neighborhoodId`, `category?`, `priority?`, `acceptHours?`, `assignHours?`, `progressUpdateHours?`, `resolveHours?`, `isActive`. Không seed giá trị mặc định → nếu tổ dân phố chưa cấu hình thì **không hiển thị hạn xử lý**.

Ảnh bài viết tiếp tục dùng `Attachment` (entity `POST`) — không tạo `PostMedia` trùng. Thông báo tiếp tục dùng `Notification` — không tạo `IncidentNotification` trùng.

Lệnh đồng bộ: `prisma db push` (không dùng `--accept-data-loss`; Prisma sẽ từ chối nếu có thao tác phá dữ liệu).

---

## 4. Workflow trạng thái

```mermaid
stateDiagram-v2
  [*] --> NEW
  NEW --> PENDING: Tổ trưởng kiểm tra
  NEW --> ACCEPTED: Tổ trưởng tiếp nhận
  PENDING --> ACCEPTED
  NEW --> REJECTED: lý do bắt buộc
  PENDING --> REJECTED
  ACCEPTED --> REJECTED
  ACCEPTED --> ASSIGNED: Tổ trưởng phân công
  ASSIGNED --> IN_PROGRESS: Cán bộ nhận nhiệm vụ
  ASSIGNED --> WAITING_EXTERNAL: tên đơn vị bắt buộc
  IN_PROGRESS --> WAITING_EXTERNAL
  WAITING_EXTERNAL --> IN_PROGRESS
  IN_PROGRESS --> RESOLVED: kết quả bắt buộc
  WAITING_EXTERNAL --> RESOLVED
  RESOLVED --> CLOSED: Tổ trưởng hoặc người gửi xác nhận
  RESOLVED --> REOPENED: lý do bắt buộc
  CLOSED --> REOPENED: chỉ Tổ trưởng
  REOPENED --> ASSIGNED: phân công lại
  REOPENED --> IN_PROGRESS: cán bộ tiếp tục
```

Frontend không gửi trạng thái tùy ý: mỗi hành động có endpoint riêng; endpoint `PATCH /status` chỉ nhận `PENDING`, `IN_PROGRESS`, `WAITING_EXTERNAL`, `REJECTED` và vẫn qua state machine + kiểm tra quyền.

---

## 5. API changes

### 5.1. AI (`api/v1/ai/incidents`, yêu cầu đăng nhập, throttle riêng)
| Method | Path | Mô tả |
| :--- | :--- | :--- |
| POST | `/analyze-image` | Nhận ảnh base64 người dùng chủ động gửi, kiểm tra MIME/kích thước, gọi Gemini, validate, trả `detectedIssues[]`, `additionalQuestions[]`, `imageQuality`. AI lỗi → `success:false` (không sinh dữ liệu giả) |
| POST | `/generate-draft` | Từ các vấn đề người dân đã xác nhận + ghi chú + vị trí đã xác nhận → tiêu đề/nội dung. Gemini lỗi → ghép mẫu chỉ từ dữ liệu người dân xác nhận |
| POST | `/validate` | Chuẩn hóa/validate một payload AI bất kỳ |

`api/v1/posts/ai-assist` cũ: bỏ `@Public()` (yêu cầu đăng nhập).

### 5.2. Incident (`api/v1/reports`)
| Method | Path | Quyền |
| :--- | :--- | :--- |
| GET | `/` (filter `status`, `category`, `from`, `to`, `scope=mine|assigned`, phân trang) | Tất cả (lọc theo quyền riêng tư) |
| POST | `/` | Tất cả |
| GET | `/:id` | Theo quyền xem |
| GET | `/assignees` | LEADER, SUPER_ADMIN |
| GET | `/statistics`, `/overdue`, `/performance` | Thống kê công khai (ẩn PII) / overdue & performance cho cán bộ |
| GET/PUT | `/sla-config` | Đọc: cán bộ; Ghi: LEADER, SUPER_ADMIN |
| POST | `/sla/check` | LEADER, SUPER_ADMIN (quét quá hạn thủ công; ngoài ra tự quét mỗi 15 phút) |
| PATCH | `/:id/accept` | LEADER, SUPER_ADMIN |
| PATCH | `/:id/assign` | LEADER, SUPER_ADMIN |
| PATCH | `/:id/classify` | LEADER, SUPER_ADMIN |
| PATCH | `/:id/status` | Theo state machine |
| POST | `/:id/acknowledge` | Cán bộ được phân công |
| POST | `/:id/progress` | Cán bộ được phân công, LEADER |
| POST | `/:id/evidence` | Cán bộ được phân công, LEADER, người gửi (ảnh kiểm tra lại) |
| POST | `/:id/resolve` | Cán bộ được phân công (LEADER nếu tự phụ trách) |
| POST | `/:id/confirm-closure` | LEADER hoặc người gửi |
| POST | `/:id/reopen` | Người gửi (khi RESOLVED), LEADER |
| POST | `/:id/corrections` | LEADER, SUPER_ADMIN |

### 5.3. Post
`POST /api/v1/posts` (type `INCIDENT`): nhận thêm `aiAnalysis` (đã được người dân xác nhận), backend sanitize lại; chặn `mediaUrls` không phải `/uploads/...` hoặc `http(s)`.

---

## 6. Role & permission matrix

| Hành động | RESIDENT | STAFF | LEADER | SUPER_ADMIN |
| :--- | :---: | :---: | :---: | :---: |
| Gửi phản ánh (AI) | ✅ | ✅ | ✅ | ✅ |
| Sửa nội dung gốc | Chỉ của mình | ❌ (của người khác) | ❌ (của người khác) | ❌ |
| Xem phản ánh riêng tư | Của mình | Được phân công | ✅ | ✅ |
| Tiếp nhận / Từ chối | ❌ | ❌ | ✅ | ✅ |
| Phân công / Điều chỉnh phân loại | ❌ | ❌ | ✅ | ✅ |
| Nhận nhiệm vụ / Cập nhật tiến độ / Báo hoàn thành | ❌ | Chỉ khi được phân công | Khi tự phụ trách | Khi tự phụ trách |
| Chờ đơn vị ngoài | ❌ | Khi được phân công | ✅ | ✅ |
| Xác nhận đóng | Người gửi | ❌ | ✅ | ✅ |
| Yêu cầu kiểm tra lại | Người gửi (RESOLVED) | ❌ | ✅ | ✅ |
| Đính chính lịch sử | ❌ | ❌ | ✅ | ✅ |
| Cấu hình SLA | ❌ | ❌ | ✅ | ✅ |

---

## 7. Kiến trúc tích hợp AI

```mermaid
sequenceDiagram
  participant U as Người dân (Expo)
  participant API as NestJS AiIncidentController
  participant S as AiIncidentAnalysisService
  participant G as Gemini API
  U->>U: Chụp / chọn ảnh, xem lại, chụp lại
  U->>API: POST /ai/incidents/analyze-image (JWT, base64)
  API->>S: validate MIME, kích thước, quyền
  S->>G: prompt có schema JSON + ảnh (key chỉ ở backend .env)
  G-->>S: JSON
  S->>S: validate & chuẩn hóa (enum, confidence 0..1, độ dài)
  S-->>U: detectedIssues + additionalQuestions (needsConfirmation)
  U->>U: Chọn / bỏ chọn, sửa danh mục, bổ sung ghi chú
  U->>API: POST /ai/incidents/generate-draft (vấn đề đã xác nhận)
  API-->>U: tiêu đề + nội dung (người dân sửa tự do)
  U->>U: Xác nhận vị trí + công khai/riêng tư → Xem trước
  U->>API: POST /posts (type INCIDENT) — chỉ khi bấm "Xác nhận gửi"
```

Nguyên tắc: AI không ghi DB, không tạo trạng thái, không suy ra GPS/địa chỉ, không kết luận mức độ (chỉ `suggestedSeverity` để Tổ trưởng tham khảo; `priority` mặc định `NORMAL` cho đến khi Tổ trưởng điều chỉnh).

---

## 8. Giai đoạn triển khai
P00 Audit → P01 DB & workflow → P02 AI service → P03 AI Camera → P04 Soạn nội dung & xác nhận → P05 Incident backend → P06 Tiếp nhận/phân công/tiến độ → P07 Lịch sử/bằng chứng/xác nhận → P08 Notification/realtime → P09 Thống kê/SLA → P10 Kiểm thử.

## 9. Rủi ro & phương án
| Rủi ro | Phương án |
| :--- | :--- |
| `db push` trên DB đang có dữ liệu | Chỉ thay đổi additive; không dùng `--accept-data-loss`; Prisma tự chặn thao tác phá hủy |
| Gemini lỗi/hết quota/model không tồn tại | Trả `success:false` + hướng dẫn nhập thủ công; thử danh sách model cấu hình qua `GEMINI_MODEL` |
| AI trả JSON sai | Validator loại bỏ trường lạ, map enum, clamp confidence, giới hạn số lượng/độ dài |
| Ảnh lớn | Giới hạn base64 ~6MB, ảnh chụp ở `quality 0.55` |
| Trùng mã phản ánh khi tạo đồng thời | Sinh mã trong transaction + retry khi vi phạm unique |
| Lộ phản ánh riêng tư qua realtime | Emit vào `officers:*` + `user:<owner>` + `user:<assignee>` thay vì cả tổ |
| Không có Stitch design cho màn mới | Tái sử dụng design tokens Espresso Dark & Vibrant + component có sẵn (`AppCard`, `AppButton`, `Badge`, `AppText`) |
| SLA chưa cấu hình | Không hiển thị hạn; dashboard ghi rõ "Chưa cấu hình thời hạn" |

