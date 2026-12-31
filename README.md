# 原型路径复验 · PM Journey Check

开发反馈说「已经修好」后，我们要从真实菜单进到原页面，再做之前出错的操作。这个工具让 PM 按可见名称编写一条路径，在指定的本机原型版本上实际打开浏览器，保存每一步的执行结果、最终画面和版本。相同计划可连续验证基线和候选版。

面向原型作者和测试人员，可单独编写、执行和复跑浏览器用例。 功能请求和问题在[本仓 Issues](https://github.com/TgStudio-PM/pm-journey-check/issues)跟进。与其他工具协作可参考[从访谈到版本验收的演练](https://github.com/TgStudio-PM/pm-journey-check/tree/main/examples/workflow)。

**Windows 直接使用**　已安装 Node.js 20+ 和 Chrome 或 Edge 的电脑，可下载 [Windows 离线运行包](https://github.com/TgStudio-PM/pm-journey-check/releases/latest/download/PM-Journey-Check-Windows.zip)，完整解压后双击 `Start-Journey.cmd`。它打开本机工作台，依赖已随包提供。运行期间保留终端窗口，结束时按 Ctrl+C。源码 ZIP 仍按下方步骤安装依赖。

![基线草稿恢复失败，候选版通过，可打开实际画面和证据包](examples/workbench.png)

## 先体验一次退回草稿复验

准备 Node.js 20+ 和本机 Chrome 或 Edge，下载并解压仓库，在项目目录执行：

```sh
npm ci
npm start
```

浏览器打开终端打印的本机地址，点击「运行当前计划」。示例会启动两份虚构的样书借阅原型，各执行两条用例。C-01 从我的待办进入、补说明、重新提交，两个版本都能完成。C-02 保存草稿后刷新，基线丢失补充说明，候选版保留。这一轮应看到 **3 条 passed，1 条 failed**。点击失败记录的「查看实际页面」，在报告中核对操作步骤与实际字段值。

运行目录 `journey-results/` 中每轮单独保存执行结果。点「打开复验报告」可查看基线与候选版的逐项对照，以及实际步骤、停在哪一步和画面。第一个目标为基线，其余目标分别与它比较。若候选版越过原失败步骤却在后续步骤失败，报告会单独标明。blocked 会保留为待复验。

点「下载完整证据包」取得 report.html、report.md、report.json、cases.csv、runs.csv 和相关截图。将 ZIP 解压后双击 report.html 即可离线查看。默认每条用例保存最终画面。如需保存通过断言时的画面，启动时加 `--capture checks`；每步留图使用 `--capture steps`。执行期间可点击「当前用例完成后停止」。该用例结束后会保存已记录的结果、截图和提交时的计划，报告列出尚未开始的版本用例。在同一工作台会话中点击「续跑上一轮未开始的用例」，可按原计划继续未开始的版本和用例。续跑另存一份报告，列明上一轮批次和续跑范围。需要完整验收时一起保留两轮结果。执行期间刷新工作台会恢复本轮状态。按 Ctrl+C 结束本地服务。

如果工作台已关闭，可解压停止时的证据包，再运行 `node cli.js studio --resume-dir "解压目录"`。Windows 运行包也支持 `Start-Journey.cmd --resume-dir "解压目录"`。工具核对包内计划、用例版本和未开始范围。确认原配置中的本机目标仍在运行后，点击「续跑证据包中的未开始用例」。如果本机原型换了端口，可用 `--targets` 提供新的入口。沿用原来的版本名称、系统代号和版本核对文件。已有版本核对配置的入口才可改地址，续跑前会读取新地址的版本文件。

## 用在自己的原型

收到单点修复时，在「本轮复验范围」选择用例，或点「选中上一轮失败或阻塞的用例」。可按需求编号、用例编号或场景筛选和批量勾选。切换筛选条件会保留已勾选的用例，运行前可清空搜索并核对完整勾选范围。命令行可执行 `node cli.js demo --case C-02`；需要多条时重复传入 `--case`。HTML 和 Markdown 报告标出未执行编号，cases.csv 保留完整计划，runs.csv 只包含本批实际执行结论。用新批次单独检查全量需求时，验收工具会提示其余用例本轮未执行。

1. 启动自己的本机原型，确认可以从入口进入目标页面。静态目录可使用 `python -m http.server 8000 --bind 127.0.0.1`。开发服务器也可使用。将[目标配置示例](examples/targets.json)里的版本和地址改成真实值，每个版本一行，地址指向入口所在目录。
2. 在项目目录运行 `node cli.js studio --targets 你的目标.json`。工作台中的示例计划可以通过「打开计划」替换，也可以直接修改用例编号、关联需求、操作及预期结果。「保存计划 JSON」可用于下一轮复验。未运行服务时，也可双击 index.html 离线编写计划。
3. 每条用例从打开相对路径开始。点击按可访问角色及完整名称定位，填写和下拉选择使用字段标签。支持重新进入、返回、刷新、字段值、可见文本和页面路径核对。至少设置一个明确的预期结果。每条用例、每个版本使用独立的临时浏览器上下文，角色与前置状态应通过页面入口准备。
4. 运行后按版本核对结果。passed 表示计划中的断言均成立，failed 表示核对步骤未满足，blocked 表示入口或操作等前置步骤未完成。结果表与截图是本轮机器复验记录，需求负责人可据此决定签收或继续核对。

本地执行器访问本机 HTTP(S) 原型，每条用例允许访问主系统和该用例引用的已配置系统的来源。需要远程接口或 CDN 的原型应先准备可本地演练的版本。计划里填写的值、截图和报告保存在本机，使用虚构测试数据即可体验。

### 跨系统核对回执

打开[借阅登记与馆藏回执计划](examples/handoff-plan.json)，或执行 `node cli.js demo --plan examples/handoff-plan.json --capture checks`。两个演练系统监听不同端口。PM 从台账的 A-17 行打开详情，记下实际借阅单号，然后到馆藏系统用这个值查回执。基线能查到回执，但回执所属单号为 A-16，最后一步失败。候选版返回 A-17，整条用例通过。

接入自己的原型时，在相应目标版本上增加 `"apps": {"receipt": {"baseUrl": "http://127.0.0.1:8011/", "versionCheck": {"path": "build-info.txt", "text": "receipt-v2"}}}`。打开路径或核对路径时填写系统代号 receipt，留空表示主系统。「记下字段值」从可见业务字段取值，「填入已记下的值」和「核对两个字段一致」引用同一用例内的保存名称。来源为空会阻塞交接。密码、文件和隐藏字段不能作为取值来源。系统缺失或其版本标记不符时，受影响用例标为 blocked，其他用例仍可执行。

**同名按钮与只读详情**　每个操作或核对步骤可展开「限定操作范围」。例如先指定名称为「借阅记录」的 table，再用内容为 A-17 的单元格定位 row，最后点击该行的「查看」。在具名 dialog 内可核对字段为 readonly、按钮为 disabled，或某个入口不可见。范围不能唯一定位时记为 blocked，即使预期按钮不可见也须先找到正确弹窗。内置演练服务可打开[只读台账计划](examples/scoped-plan.json)体验。上述检查描述浏览器所见状态。

**核对筛选结果数量**　在计划里添加「核对可见项目数量」，选定控件角色并填写预期数量（含 0）。可以限定到具名区域或弹窗，也可以填完整可见名称，只统计同名项。先核对「筛选完成」或相应空状态，再数当前页的可见项目。分页和虚拟列表仅以当前页实际呈现为准；使用 row 时，范围内可见的表头行也计入。报告同时记录预期数量和实际数量。

**核对下载的交班表**　在计划里添加「下载 CSV 并核对单元格」，指定下载按钮或链接，再填写标识列、记录标识、待核对列和预期文字。例如以「记录号」定位 INS-107，检查「最近复检不良数」等于 0。执行时实际点击控件、读取下载文件并查找唯一记录。前导零、空单元格和带引号的逗号按文本核对。支持 UTF-8 CSV（可带 BOM），每份最多 4 MiB。报告保存下载文件名、摘要和核对结果。成功定位时，同步记录 CSV 的行号与实际文字，空单元格显示为空字符串。原始表在核对后清理。[Lotshift 质检交班台](https://github.com/TgStudio-PM/lotshift-quality)提供临时工位，可从两次复检一直复跑到交班表下载。


**核对导出记录范围**　在「下载 CSV 并核对记录数」填写预期数量。筛选列名留空时核对全部记录。若要检查导出只包含已选产线，可另设「产线」的完整匹配值，并分别核对整表数量与该线数量。完整匹配区分前导零和空值，预期填 0 可核对没有匹配记录。表头不计入记录数，只有表头的导出共 0 条。报告保留匹配数量、整表数量和文件摘要。

## 与验收记录接续

**先确定接收方打开哪一版**　targets.json 的 version 默认是计划声明的版本名。若交付包提供版本文件，可为目标添加 `"versionCheck": {"path": "build-info.txt", "text": "borrow-candidate"}`。也可将 text 替换为 sha256，填写该相对路径文件的已知 SHA-256。文本检查忽略首尾空白、UTF-8 BOM 及换行差异。每个目标开始前实际读取一次文件，报告留下地址、核对结果和实际摘要。文件不符或无法读取时，该目标用例记为 blocked，业务步骤不执行。未配置时会明确显示使用声明版本。

`cases.csv` 包含用例编号、需求编号及场景，`runs.csv` 包含版本、执行结果和证据位置。将这两张表与自己的需求清单一起导入[验收数据诊断](https://github.com/TgStudio-PM/PM-product-workflow/tree/main/tools/acceptance-audit)。证据相对于该轮输出目录定位，交接时连同截图和 report.json 一起保存。

仓库还提供一个可直接复验[验收数据诊断](https://github.com/TgStudio-PM/PM-product-workflow/tree/main/tools/acceptance-audit)公开页面源码的[示例计划](examples/audit-plan.json)。在该项目目录启动本机静态服务器，将 targets.json 指向其端口，再用下列命令执行。

验收停止和续跑后的两批结果时，保留同一份 `cases.csv`，把两份 `runs.csv` 的执行行合并为一张表，只保留一行表头。每批证据包各自解压。在 PM-product-workflow 的验收诊断中选择两个解压目录共同所在的上级目录，或在 CLI 为每个解压目录分别填写一次 `--evidence-dir`。工具按执行行的 `run_id` 找到所属证据。

两张表也保留 case_revision。它由用例、关联需求、场景及有序步骤生成。两轮同号用例的步骤或预期发生变化时，可据此区分。runs.csv 的 run_id 对应本轮证据目录，汇总多轮记录后可定位所属批次。

每个证据包含一份可重新导入工作台的 `plan.json`。只选部分用例时，计划保留本轮所选用例的完整步骤，包括失败或阻塞后未执行的步骤。接收人解压后可运行 `node cli.js studio --plan "交接目录/plan.json" --targets "本机目标.json"`，工作台会预载交接计划，核对目标后点击运行。Windows 包也可运行 `Start-Journey.cmd --plan "计划绝对路径" --targets "配置绝对路径"`。计划包含步骤里填写的测试值，分享前请核对。运行后继续编辑或切换计划，工作台会标出已有结果所属的提交版本。切换到另一份计划后，即使用例编号相同，也须按新计划选择复验范围。

证据包 report.json 的 screenshotSha256 记录每张最终截图与步骤截图的 SHA-256。接收方可在验收数据诊断中选择解压目录，定位漏传画面、不同批次的表或与打包时字节不同的画面。

```sh
node cli.js run --plan examples/audit-plan.json --targets examples/targets.json
node cli.js demo --browser chrome
node --test
```

`--output` 指定结果根目录，`--timeout` 设置单步等待毫秒数。默认依次尝试 Chrome、Edge、已安装的 Playwright Chromium，可用 `--browser chrome|msedge|chromium` 明确指定。CLI 的 run/demo 命令退出码 0 表示全部断言通过，1 表示出现失败或阻塞，2 表示参数、环境或启动错误。内置 demo 预期退出 1。

项目采用 [MIT 许可证](LICENSE)，配合 [PM-product-workflow](https://github.com/TgStudio-PM/PM-product-workflow) 的业务路径验收阶段使用。

维护者可在 Windows 的 Git 检出目录运行 `.\tools\pack-windows.ps1 -OutFile .\PM-Journey-Check-Windows.zip`。打包脚本从当前提交提取源码，按锁文件安装运行依赖，写入 BUNDLE_INFO.json，并输出 ZIP 的 SHA-256。已具备 npm 缓存时可加 `-Offline`。运行包沿用使用者安装的 Node 和浏览器。
