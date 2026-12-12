# 从访谈到版本验收

**工作场景**　借阅员在待办中处理退回的借阅单。PM 需要确认原编号能否保留，以及补充说明保存后刷新能否恢复。基线和候选各跑同一套操作，再按版本把执行记录交给验收同事。

将以下四个独立仓库放在同一父目录。压缩包解压的目录可改为对应仓库名，也可直接用 git clone。

- [pm-research-notebook](https://github.com/TgStudio-PM/pm-research-notebook)
- [pm-spec-review](https://github.com/TgStudio-PM/pm-spec-review)
- [pm-journey-check](https://github.com/TgStudio-PM/pm-journey-check)
- [pm-acceptance-audit](https://github.com/TgStudio-PM/pm-acceptance-audit)

在 pm-journey-check 目录执行：

```sh
npm ci
node examples/workflow/run.cjs
```

需要 Node.js 20+、GitHub 四仓当前版本和能启动的本机 Chrome 或 Edge。运行结果写入新的 journey-results/workflow-* 目录。打开其中的 README.md 可以依次查看各阶段产物。独立使用任一工具时无需准备其他三个仓库。

## 亲自走一次产品评审

| 环节 | 打开什么 | 核对什么 |
| --- | --- | --- |
| 读材料 | 本目录 interview.md 与 review-notes.md | 访谈提出期待，复评记录确认两条需求，旧页面现象作为背景 |
| 核对候选 | 将生成的 draft-notebook.json 导入调研笔记 | 三条判断先进入待确认，每条引文可定位。candidates.json 是随附的候选样本 |
| 确认范围 | 对照本目录 decisions.json 与生成的 confirmed-notebook.json | 演练只采用随附的两项虚构决定。跨馆签收仍待确认，未进入 BUSINESS_RULES.md |
| 对照两版 | 将 review.json 导入条款评审 | BR-002 的基线只覆盖保存提示，本轮明确了刷新恢复 |
| 复验页面 | 打开 browser 子目录内本轮 report.html | C-01 两版都通过。C-02 基线不满足本轮预期，候选通过，可查看截图与预期值 |
| 对照验收 | 打开 audit.md，或用验收工具读取本轮 requirements.csv、cases.csv、runs.csv | 目标选演练候选、基线选演练基线。候选有 2 条有依据的通过用例，C-02 的路径版本一致 |

两份输入和候选均为虚构示例。演练会实际启动本机浏览器，执行结果、截图和批次编号均在当次运行时生成。Coding Agent 的输入任务文件也会生成，可另外交给使用者自己的 Agent 验证其他候选。
