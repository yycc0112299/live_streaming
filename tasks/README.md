# 任務檔（Claude 決策、Codex 執行）

Claude 把需求拆成這個資料夾裡的任務檔，本機的 bridge 每 5 分鐘讀一次遠端分支上的任務檔，把符合條件的任務交給 Codex。Codex 做完把狀態改成 `review`，Claude 重跑測試、審核，通過後打 git tag，再把狀態改成 `done`。

## 檔名與格式

檔名：`TASK-XXXX-簡短英文名.md`（例如 `TASK-0001-add-readme.md`）。範本在 [`_TEMPLATE.md`](_TEMPLATE.md)，底線開頭的檔案 bridge 不會讀。

開頭的 YAML：

| 欄位 | 說明 |
|---|---|
| `id` | `TASK-XXXX`，跟檔名一致 |
| `title` | 一句話說明 |
| `status` | `assigned` → `in_progress` → `review` → `done`；卡住時是 `blocked` |
| `owner` | `codex` 才會被派工 |
| `depends_on` | 前置任務的 id 清單；全部是 `review` 或 `done` 才會派工 |

內文要寫清楚：要做什麼、限制、怎樣算完成（含要跑的測試指令）。

## 規則

- 新功能要加開關，預設維持舊行為；舊版不刪，要能馬上切回。
- Codex 完成時在任務檔寫「## Codex 回報」，寫明舊版在哪裡、怎麼切回。
- 需要使用者決定的事寫進「## 需要使用者決定」，狀態改成 `blocked`。
- 每次完成都要記在 [`../PROGRESS.md`](../PROGRESS.md)。
- 不准 force push、改寫歷史、刪除 tag；不准提交密碼、金鑰、私人網路資訊、本機使用者路徑、個人影像。
