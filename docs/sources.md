# Nguồn tham chiếu theo role
Mọi quy trình trong `roles/*.md` được diễn đạt lại (không sao chép) từ các tài liệu sau. Phần "áp dụng cho agent" là suy luận của bộ này, không phải trích dẫn.

| Role | Nguồn |
|---|---|
| Main Agent | Anthropic, Building effective agents (orchestrator-workers, evaluator-optimizer, gate lập trình): https://www.anthropic.com/research/building-effective-agents |
| requirements | Amazon Working Backwards, PR/FAQ: https://coda.io/@colin-bryar/working-backwards-how-write-an-amazon-pr-faq |
| architect | Design Docs at Google: https://www.industrialempathy.com/posts/design-docs-at-google/ ; Design docs - A design doc: https://www.industrialempathy.com/posts/design-doc-a-design-doc/ |
| implementer | Google Eng Practices, Small CLs: https://google.github.io/eng-practices/review/developer/small-cls.html ; CL descriptions: https://google.github.io/eng-practices/review/developer/cl-descriptions.html |
| test-engineer | Google Testing Blog, flaky tests: https://testing.googleblog.com/2017/04/ ; Software Engineering at Google, ch.14: https://www.oreilly.com/library/view/software-engineering-at/9781492082781/ch14.html |
| verifier | AWS Builders' Library, Automating safe, hands-off deployments: https://aws.amazon.com/builders-library/automating-safe-hands-off-deployments |
| reviewer | Google Eng Practices, code review: https://google.github.io/eng-practices/review/ ; What to look for: https://google.github.io/eng-practices/review/reviewer/looking-for.html |
| security | Microsoft SDL, secure design review and threat modeling: https://www.microsoft.com/en-us/securityengineering/sdl/practices/secure-by-design ; Microsoft Learn: https://learn.microsoft.com/en-us/training/modules/introduction-to-secure-devops/7-understand-threat-modeling |
| sre-release | Google SRE book ch.32: https://sre.google/sre-book/evolving-sre-engagement-model ; SRE Workbook ch.18: https://sre.google/workbook/engagement-model ; AWS Builders' Library (rollout, one-box, rollback) |

## Chưa có nguồn đủ tốt
red-team, privacy-audit, perf-chaos, infrasec, client-sdk, posix-qa (đang ở `roles/experimental/`). Cần tra tài liệu chuẩn của từng lĩnh vực (OWASP, Netflix Chaos Engineering, tài liệu rollout của Microsoft...) trước khi đưa vào đội hình chính.

## Ghi chú về độ tin cậy
- "Người viết khác người kiểm", ngưỡng JEV, số vòng sửa, và việc coi check chưa cấu hình là "chưa kiểm chứng" là quyết định thiết kế của bộ này.
- Tài liệu PR/FAQ được tra qua bản tổng hợp thứ cấp dẫn AWS; bản của Colin Bryar ở trên là nguồn gần gốc nhất tra được.
