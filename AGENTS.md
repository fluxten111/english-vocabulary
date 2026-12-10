# english-vocabulary project rules

## 2026-12-10 accepted teaching and production release

- 用户已验收基础/详细讲解形式并明确批准沿原PR14完成必要正式接入、合并和发布原网址；不新建PR，不重复要求同一形式验收，不提前改V0.1.3流程。保留已知质量/网络风险，CI/发布/线上功能分别验证，不把形式通过扩写为全部词义永远无误。
- 当前正式候选分工：千问3.7 Flash生成/返工，千问3.7 Plus主审，GLM5.3 Flash副审；两者独立审同稿、双方批准才准入。沿用原词典/原音、登录、签名、DO账本及费用上限；GLM只能审核，未知费用不清零。此条覆盖下方旧的Plus单审默认说明。

## 2026-12-05 user-confirmed production model roles

- 默认由千问 3.7 Flash 生成和修订新词的中文释义、英文解释、例句和详细讲解，由千问 3.7 Plus 单独审核原稿和修订稿。音标和原音来自现有词典。用户明确要求改模型时按其要求办理。开发方可以建议变更，须先说明原因、预计费用和测试范围，由用户明确同意后才实施。小样本对照的授权只适用于该次实验，正式默认设置须另经用户同意才可调整。
- 正式 Worker 候选配置须保持 `LESSON_PLUS_GENERATION_APPROVED = "false"` 与 `LESSON_PLUS_REVIEW_APPROVED = "true"`。CI 使用部署配置检查发送到模型的生成、审核、修订、复审请求。真实验收用 Flash 新生成的材料核对 Plus 审核和页面学习流程，同时复验已知错译与此前未生成过的词。Plus 生成的历史试验稿、缓存结果和模拟响应不得充当 Flash 实测。正式发布后复核在线模型分工，明确区分本地配置、真实试验和生产生效。

## 2026-12-05 current explicit authorization and eighteen-item check

The user approved one repair PR for task1 (blocked on-demand lessons) and task2 (V0.1.2 acceptance and old-record preservation); cost reconciliation is after user acceptance. This resumes those tasks, superseding the older governance-only pause. Do not create a second PR or merge/deploy production before explicit user approval of the reviewed result. No new owner diagnostic endpoint is approved. Preserve existing monetary ceiling/history.
Before delivery, explicitly report G01-G18 status with evidence using the PR template; the complete do/do-not/evidence list is in the existing project collaboration protocol section12. These are manual execution/delivery requirements, not an installed automatic enforcer. Never claim permanent compliance from writing the checklist. Preserve historical issue IDs and prior review rounds.

## Latest explicit user control — overrides older carrier approvals

- If the user has not explicitly requested a PR, ask before choosing either to open a PR or to proceed without one. Do not create first and explain afterward. A closed PR or necessary corrective carrier is not an exception; previous repair/merge/release approval does not authorize a new PR. Local reviewable, uncommitted preparation is allowed while that decision is pending.
- Freeze the current requested scope. A password change does not silently include historical lesson-semantic repairs, extra branches or production diagnostic endpoints. Record other issues and ask before materially expanding scope, checks, time or spending. Do not start a new large audit cycle by default for a small change; retain existing review requirements and ask about any disproportionate plan before executing it.
- Current priority is governance correction from the user feedback, not automatically resuming product work. Record repeated G06/G07/G10/G12/G18 failures; writing rules is not proof of lasting compliance. No new PR, merge, production diagnostic deployment or paid model calls are authorized by this rule-edit task. The owner diagnostic deployment was rejected by automatic approval review and has not run; do not bypass that rejection.


## Mandatory collaboration, issue memory and MD handoff

- Latest V012-Q6: the user explicitly chose a familiar self-set website password rather than remembering/copying the backend random token. Implement separate password login and expiring/revocable sessions, optional device remembrance, no plaintext password in code/log/learning backup, persistent login throttling, and preserve existing owner token/API keys, financial gates and learning records. This replaces the pending long-token manual-entry handoff. The original V012-Q1–Q5 verification remains unfinished; do not report only the login child as whole-version completion. Do not publish the user-provided password or private configuration. Authentication expands review impact: independently review all owned code and the full delta, retain prior sixteen rounds, and follow the applicable preview/approval/release requirements.
- 2026-12-04 continuation: the user explicitly approved an additional CNY1, cumulative ceiling CNY2.25, retaining all prior expenditure/unknown exposure and immutable baseline, no auto-topup or model change. PR10 is merged; confirmed production R11 article-rule error and R12 cached-material recall remain in the same original corrective task. A closed PR cannot accept commits: a necessary corrective carrier must retain the twelve-round history, reviewed full-audit baselines, all Q/R objectives and existing merge/release authorization; do not reset the task or request another round/start approval.
- Current instruction (2026-12-04): the user explicitly resumed the original V0.1.2 correction and authorized completing it, merging and publishing the original website. Continue V012-Q1–Q5 on PR10; verify real generation, detailed lessons, existing legacy upgrades and preview/production parity, then merge/deploy within this scope without another start/merge request. Preserve all review gates, original CNY1.25 exposure and history. GOV-Q1 governance edits alone do not mean the product is fixed; V0.1.3 remains unopened.
- Before acting, read the project's current reading index, version-independent collaboration protocol, current issue/round ledger and approved product MD. Treat older MDs as history or inherited protections, not a reset of goals, permissions or communication rules. Future MD4/MD5 handoffs retain this protocol, issue IDs, unresolved work, actual review history, data/API protections and budget history.
- Start each response by briefly explaining the user's request/correction and its effect on the complete active objective. Register user product/manual-test/AI-behavior feedback as Q issues; CI/Codex/independent findings as R issues. Use version/task/PR prefixes to preserve older IDs. Write review iterations as “第1轮/第2轮”, separately from issue numbers and the original manual R1–R8 test numbers. Keep the unique current ledger in the existing project version log, not per-round reports.
- Each issue records source/evidence, actual and expected behavior, confirmed/risk/suggestion, product version/MD clause, current versus future scope, user authorization, completion criteria, parent/duplicate links, cause/plan, status and verification. Future deferral requires the user's decision; a current promised defect cannot silently move to the next version. Retain all unresolved issues across chats and rounds.
- Freeze the complete approved objective and its necessary conditions before implementation. Internal steps cannot become separate deliveries without agreement; separately deliverable/acceptable phases need user agreement. A completed child does not complete its parent while any necessary child is failed, blocked, untested or paused. “Focus on old-feature regression” adds checks; it never removes new features, old-data upgrades or preview/production parity.
- During work say which Q/R is being addressed, what it means, the cause/solution, impact/protections, evidence and remaining work. Continue authorized fixes; ask clearly only for genuinely missing decisions. Do not end with only “a problem was found” or send known-broken output as a completed product. User-requested intermediate previews must be clearly limited, with unresolved IDs.
- Every PR delivery shows ALL actual rounds, fixed SHA, CI status/link/scope, Codex and independent review status/link/scope, R findings, causes, actual fixes, retest evidence and remaining items. Report the full history, not only the final green check. Keep original review IDs. Explain any test changes and their requirement basis; never remove/weaken assertions, skip checks, strip semantic fields or hand-edit samples to manufacture green results.
- Provide the actual preview link, prepared isolated data and numbered operation/expected-result/developer-result/untested table in the same delivery. Development owns code diagnosis/repair and basic checks; user experience testing is complementary. Do not make the user create test fixtures or act as the first code debugger.
- Before merging verify preview and production frontend/backend versions, flags, routes, auth, trust key, storage, content upgrade and cache/financial handoff; only safe credential-presence metadata. Test uncached real generation and existing legacy data upgrade, then related old features. After merge provide the original production URL and the current-version core test table plus regression checks. CI, hashes, merge and deployment are distinct from real production capability.
- Do not create another PR to reset rounds or turn an existing authorized repair into a new user task. Prefer continuing an open PR; explain when a closed PR requires a corrective carrier, preserve the objective/approval context, and never use the carrier as a completion claim. Pause instructions override execution of earlier merge approvals until resumed.
- Durable project files are the memory source; do not promise infallible cross-chat/model memory. The existing eighteen-item self-audit G01–G18 retains its original mapping; writing rules only implements governance measures, not proof that product defects or future behavior are solved.
- Apply the user's latest Token preferences and give advance notice when a stated target is expected to be exceeded; state when weekly usage is not observable. API monetary authorization remains separate. Inventory existing API/secret reuse before asking for setup; do not ask to re-register or replace a working key without evidence.

## Complete version delivery and preview/production parity

- 2026-12-04用户判定本次V0.1.2交付失败、评分5/10；R1—R8旧功能回归通过，仅证明旧功能。必须在同一纠正任务内补齐正式站新词按需生成、基础/详细讲解及旧词同模式升级，沿用文字版不显示旧图片，保护词典/DeepSeek、网址、词表ID/学习位置/首次及真实历史。问题1和3同为新词生成失败，保留原反馈但根因不重复计完成数。
- 以用户批准的当前小版本完整目标为交付单位。内部步骤可以拆解执行，未经用户同意不得缩减目标，或把文档、CLI、本机样例、前端上线、旧功能保底分别冒充整版完成；持续推进到完整可验收结果。阻塞明确说明实际原因和需用户操作，不能以“尚未启用”排除本版必需功能后报告已完成。
- PR预览必须提供可操作链接、预备隔离数据、操作/预期/未测项测试表；预置教材不证明按需生成。实际验证至少一个此前未生成的词从输入到审核、自然原音、基础/详细讲解及完整学习；同时验证旧词含已有记录升级，不能只测新建样例。
- 预览与正式交付核对同一受审代码及功能开关、API路由、后台受审版本、凭据存在性（不输出密钥）、认证、签名公钥、数据库绑定、缓存/费用继承及教材格式/升级。没有用户明确同意，不得把预览启用且本版要求的功能留在正式站关闭。差异会影响功能即阻断交付，不能靠临时样例掩盖。
- 用户批准合并后，交付原正式网址与合并后测试表。测试必须首先覆盖MD和当前小版本全部核心任务（本次为真实新词生成、详细讲解、新旧教材统一、正式环境实际链路），再回归旧功能；不能用旧功能8项全过、CI绿灯、HTTP200或文件哈希一致替代本版目标验收。公开页面、后台及真实用户入口分别验证；任一必需环节缺失不得报整版完成/成功优化。
- 不覆盖或清空正式学习记录来升级教材；原材料/费用/失败证据保留，新材料经核对再替换内容且可追溯。旧图片可不再显示，但不删除历史来源或破坏旧备份。仍保留现有PR审批、CI/独立/Codex Review、费用和项目日志规则；不创建额外报告。


## Historical approved milestones — current execution state is above

- 2026-12-03最新交付安排：用户要求在未合并PR内提供可操作审核版，暂时使用Plus生成和审核；人工通过并明确说合并后再合并部署，合并后再核对正式站旧功能，模型降费/更换后置。此项扩展先前三词试验到本次功能审核预览，不授权提前合并/部署，不扩大原1.25元测试总额。提前完成受影响旧功能回归、隔离测试数据和真实入口核验，提供聊天测试表；不让用户手工准备词表。预置教材须独立核对，AI修订标实际来源、原稿/费用不覆盖；通用模型误判如实列为未解决，不能冒称全部词准确率通过或把测试数据当全自动能力证明。

- 2026-12-03最新模型范围：用户可点击明确允许在原1.25元试验总额内，让固定Qwen3.7-Plus-2026-05-26同时生成和独立审核，先逐词对照3个问题词。只是小样本试验，不是默认切换、合并或部署。生成和审核各按0.10元保守预留、有效usage后实际结算；保留旧账/未知风险。Plus生成须显式角色授权与对应金额档位，Flash仍默认；生成模型须进入草稿、操作/收据、审核摘要及准入身份，不能复用Flash稿冒充Plus生成。
- 2026-12-03已撤回可选排名正则删除试验：独立复核确认整行删除会损失混合行里的有效语义说明，而且真实seldom稿的核心讲解仍有不确定排名及错译。保留失败原稿/提交/费用与撤回回归测试；完整字段交给独立审核，不通过删信息或手工改样本制造质量成功。显式512思考/1512完成Token用于综合审核，原分离翻译审核1024/3424不变，思考计费，原预算不扩。


- 2026-12-03降费试验补充：用户认为每月20—30元偏贵；在已批准的同一Flash/Plus和1.25元总额内，增加显式可选的单次Plus综合审核试验，覆盖词义、词性、用法及全部中英字段，只返回逐字段覆盖和有原文引用的实质问题。既有分离审核路径保留，云端新开关默认关闭。独立审核、输入/模型/协议绑定、失败关闭、原稿及全部费用历史不削弱；试验通过不能冒充正式启用或人工验收。前三轮全仓已完成，本轮审修改及影响面并跑全量CI。

- 2026-12-03最新模型试验授权：用户明确允许保留Flash生成、试用固定Qwen3.7-Plus-2026-05-26做独立内容审核，总额仍1.25元，不重置旧账。中文盲回译仍Flash；词义/用法和中英对照审核可用Plus，单次按保守0.10元预留并在有效usage后实际结算，未知用量保留全部风险。模型切换必须进入费用绑定、审核协议和准入身份；只有结构绿灯或AI同意仍不算质量通过。先复验原失败样本和全新词，不把试验授权等同于正式启用/合并/部署。这一明确授权替代下方旧“不得换模型”约束的相应部分。

- 2026-12-03最新授权：继续新分支制作词典范围内按需生成；不设置API请求次数或PR修复轮次门槛。审查前3轮（R1/R2/R3）分别固定head独立检查全部自有代码，R4起只检查修改及影响面，每轮CI仍全量；不为凑轮数重复检查。旧次数/轮次限制被本条替代。旧账/未知用量保留，已完成且摘要绑定的收费收据按实际usage结算，不把累计历史预留冒充实际花费；仍保留既有人民币实际费用上限、单次保护和失败取证。现有密钥、DeepSeek用途、主网址、历史与人工合并审批不变。


- 2026-12-03最新范围：用户明确先合并当前版，再解决词典收录范围内所有单词按需生成与学习。PR7已获明确批准并合并2848730e4，原publish14部署成功、公开资源匹配；新词完整能力不算已验收。后续在fix/v012-new-word-learning-20261203分支继续，不直接改main，不因样本名单限制新词，也不预生成全词典。点击生成才启动付费；打开/刷新旧混合词表、格式检查不得收费，已知目录回填只读本地。保留原网址/API/历史及准入保护；旧125次门槛已被最新免次数授权替代，旧160次/1.60元待答选项作废，不再重复询问；原1.25元实际费用上限和未来PR人工合并审批保留。

- 2026-12-03最新授权：用户明确“以后不需要向我授权轮次，我全部同意，只需要交付成品”。批准需求内修复持续推进，不因3轮、5轮、10轮等次数再次请求授权；历史计数保留用于追踪，解决并验证通过即停止，不为凑轮数循环。该决定覆盖本文件及旧MD中的轮次门槛，不扩张费用、需求或合并发布权限。继续本次安全诊断及保留原未知用量后的有限复验，累计125次/1.25元不变。

- 2026-12-03新词语义修复：用户明确继续解决错译放行与审核误拒；可点击追加最多25次文字调用，累计125次、保守总费用1.25元（显式user-20261203-v012-125）。保留原100次及旧1元预留、授权变更历史，不换模型、不生成图片。词义/用法与逐句中英对照独立请求，两项均通过才准入；无原文依据或与词典原例冲突先复核，不能强改正确教材或冒充通过。本批沿用额外最多五轮的第5轮，费用授权不重置修复计数，不合并部署；原UI/1秒播放和既有接口保留。

- 2026-12-03最新微调：用户要求讲解卡进入/切词后延迟约1秒自动播放（1000ms），手动播放仍立即响应；快速切词/退出/手动播放取消待播，同卡重绘不重置计时。第4/最多5额外授权批次，不新增付费、不合并部署，其他范围保持。

- 2026-12-03用户反馈：人工表2详情/3宽屏/4窄窗通过，5手动录音通过、进入/切换讲解词卡未自动播放。按当前明确要求修复teach每次逻辑进入一次自动播放，同卡重绘/展开不重播，旧音及时停，失败留手动入口；不改其他阶段策略、不提前启动V0.1.3整体流程。沿用额外最多五轮（此前已用2轮，本批第3轮），100次付费上限已满，本次不新增付费。新词自动质量仍阻断，不冒称已完成。

- 2026-12-02最新追加：同PR #7最多再五轮修复，并非必须执行五轮；解决并复查通过即停止，不重置原累计修复数。用户明确允许移除学习页右侧进度栏，保证长讲解简洁且宽度适合阅读。可点击授权累计最多100次文字请求（显式user-20261202-v012-100），新增至多10次/预留0.10元，原费用总额仍1元；5全新词各生成及审核，保留旧账本/原稿/失败证据，不换模型、不生成图片、不合并部署。本条替代下方“右侧栏不改”的旧范围限制，不扩大到V0.1.3流程改造。

- 2026-12-02再授权：独立教材复核发现词义范围问题后，用户允许累计最多90次文字请求，显式user-20261202-v012-90，任务费用仍1元。原80次授权、全部预留/原稿保留。用于加强通用生成约束后重新验证5词与逐词审核；在旧缓存外使用明确的新准入版本，不覆盖旧教材，不把旧AI批准当新版本证明；不换模型、不合并部署。

- 2026-12-02追加明确授权：同PR仅调整teach讲解卡/详情/等待页，词头音标与原音控件置顶、缩小空白、详情分类展开；右侧学习栏不改，V0.1.3再处理。另测5个此前未生成词，最多新增20次文字请求、预留0.20元；原60次/0.60元保留，显式user-20261202-v012-80参数才允许累计80次，任务费用上限仍1元，默认调用不自动扩额。沿用旧质量门、失败/未知用量阻断、密钥私有、原流程/历史和人工合并审批；不生成图片、不合并部署。

- 最新明确决定：用户选择A，目录外新词经词典约束、程序检查与单独AI审核通过后可进入学习，必须显著标“AI生成，未人工审核”；审核失败或不确定不放行，不能伪造人工核对或用户验收。用户要求teach讲解页取消“显示中文”按钮，默认展示单词中文翻译与中英文解释/例句，参考百词斩信息层级，图片/考频仍不做；其他阶段特别是听写的答案隐藏规则继续保护。同PR #7继续，不合并/正式部署。

- 用户已批准按MD3路线开始网站V0.1.2（Q3B），并要求持续推进至有完整条件的可操作预览。本PR延续P1词典核查、P2文字质量、P3缓存与P4三十词覆盖；V0.1.3四类新卡片及V0.2以后未解锁。保留旧首学阶段，不将“MD3”当网站版本号。
- 正式网址保持 `https://fluxten111.github.io/english-vocabulary/`。允许teach卡增加例句译文和可折叠详细讲解，不重构布局/阶段；保护原词典与DeepSeek连接。仅临时开发/预览核查，不切生产版本、不合并。候选须经上方最新批准的A策略及独立审核证据才能成为checked/ready教材；不得把AI审核冒充人工核对或用户验收。
- 用户对本次千问样本批准最多人民币1元，先5词；后于2026-11-30明确将累计最多10次扩至60次文字请求。旧账本6次请求与预留不清零；原默认10次策略不放宽，60次须显式传入该次授权。不生成图片、不购买数据库、不挪用DeepSeek预算。密钥/生成物/教材修订/预览场景均在仓库外私有目录，CI只跑受控测试，不得真实调用模型。
- 实际API Key/业务空间接通、词典实查与原音自然播放、语义/讲解质量、缓存和完整学习尚须分别验证。不能用本PR测试通过或候选有JSON结构冒充V0.1.2完成。

本文件适用于本仓库，补充已有适用规则，不覆盖工作区或用户指令。当前按上方明确授权实施网站 **V0.1.2**，旧V0.1规范作为无冲突保护项；V0.1.3及V0.2以后未解锁。MD3/MD V2是文档修订号，不是网站版本授权。

## Development boundaries

- **回应与推进：**先直接回应用户反馈，重点标明结论和实际状态。已获授权的必要步骤持续执行；若需要用户决定，明确提出自包含问题、说明原因与影响，不能只说“等待/尚未开始”就停止。等待答案期间继续不依赖该答案的工作；沉默不视为同意。
- 2026-11-30用户追加授权同PR #7补齐目录外新词在线准备、等待页局部排版及N06/N07两项P2；原3/3修复记录保留，此批为额外明确授权，不自动重置上限。质量放行策略须明确，未获准前不把自动审核冒充人工核对。原样本验收/合并决定不扩大到此后新增提交；新增候选须重新交付。

- 每次先核对分支、工作区和远程；使用独立分支与PR。**PR合并必须经过用户明确批准，这是最高优先级项目规则。**不得自动合并、绕过PR直接修改main或发布。用户批准且完成PR合并后，允许现有publish.yml自动部署网站。
- 修复前先复现并定位；列明文件、模块和影响，采用最小修复。涉及多个模块先解释方案，不擅自重构无关模块或改变确认过的产品逻辑。
- 保留词表、ID、已确认位置、首次完成和真实历史；失败不能算完成，不以清空记录解决兼容问题。阶段验收后保留可恢复提交。
- 修改后按本轮任务检查，再核对MD与用户要求，执行相关旧功能回归及系统检查；失败不得宣称完成。记录失败、未测项和回退，不预填用户验收或下一版节点。
- 遵守适用的同步资料只读规则；不要将私人文档、聊天记录、密钥、录音或学习数据上传到公共仓库。

## Checks and requirements

使用Node 22.13+及npm：`npm ci --ignore-scripts --no-audit --no-fund`，然后`npm run ci`（静态构建、Node测试、JavaScript Lint）。当前无TypeScript，不能报告类型检查通过。

有效验收范围包括：用户持续红线、本轮要求与批注、当前版本适用MD、批准方案、通用检查和受影响旧功能回归。每个PR须在模板中提供对应条款/原文、批准范围和可核对证据；私人MD不可供远程审核时，提供相关且无敏感信息的摘录，不让审核者猜测。缺少依据时标记无法验证，不擅自补造需求。

流程及已确认的V0.1约束见[质量审核流程](docs/quality-review.md)；已知缺口见[基线报告](docs/quality-baseline-20261104.md)。历史报告不是当前提交的测试证明。

## Code Review Rules

审核以发现问题和最小修复建议为目的，不直接改产品代码。先阅读PR要求与差异，再追踪受影响调用、状态和测试；通过数不代表任务完成。

1. **测试覆盖与异常：**对每个受影响用户动作检查正常、边界、失败和恢复路径。重点看空/重复输入、10+2分组、多组末尾、刷新恢复、快速重复点击、断网、150秒准备截止和迟到结果、音频失败、麦克风拒绝、保存失败、损坏/重复备份。只报告与当前改动相关的缺口，不要求无关改动补齐全站测试。
2. **测试绿但用户失败：**确认测试是否真的执行用户路径。VM/假DOM、手工触发音频回调、正则匹配HTML和成功返回的替身不能证明真实点击、自动播放许可、焦点、键盘、滚动或布局稳定。UI改动需有同条件前后截图及相应真实交互证据；缺证据标记未验证，不把推测写成已复现。
3. **需求与验收：**逐项对应本轮任务最终结果、MD适用条款与用户批注。检查最终文案、默认显隐、按钮可发现性和数据语义，不能只验证元素存在。区分批准实施、功能跑通、测试通过、用户亲自验收和下一版批准；未批准的精简复习、播放策略或其他版本功能不得偷渡。
4. **学习流程回归：**声音卡默认隐藏拼写/中文，主动查看事实正确记录；先说后听不能提前泄漏原音；自己的录音不算标准原音；旧音频回调不得写入新词。检查词卡/图文与同一词义对应、拼写先提交再揭晓、弱项必要重练、继续最近真实学习、完整手动再练独立会话且保留首次历史。完整再练和待定的精简复习须准确区分。
5. **断言质量：**检查是否断言了用户可见结果及持久化后果，而非仅不抛错/真值/调用次数。排查空循环、未await、未执行回调、吞异常、永远成功的模拟、删除/弱化断言、skip/todo/only；涉及失败时验证无错误进度和无数据丢失。测试名称应与实际断言范围一致；缺失断言不等于已经证实产品有错。
6. **安全、数据及范围：**检查不可信输入渲染、备份验证/事务保存、并发覆盖、异步过期结果、Secret泄漏、日志隐私和外部调用额度。CI不得获得不必要写权限、运行不可信代码时注入密钥或绕过检查。警惕无关大改、改规则迎合测试、删数据掩盖问题；优先局部修复并说明回归范围。真实付费调用遵守已有授权，不在CI自动消费。

### Review priorities and merge control

- **先检查实现：**检查新代码的分支条件、状态转换、异步顺序及失败处理，寻找逻辑错误、实际功能故障和安全风险；测试全部通过也须检查实现本身及其对旧流程的影响。
- **严重问题优先：**优先报告有证据支持的P0/P1；P2/P3问题和非阻塞优化建议单独记录并说明影响，避免掩盖严重问题。不得为缩短报告而遗漏本次适用的验收失败，或将其自动降级为优化建议。
- **人工决定合并：**不允许AI自动合并PR或开启自动合并。CI通过、AI未发现问题、审核规则满足均不构成合并授权；必须由用户人工决定是否合并，审核AI只提供意见。

### Finding format and decision

每项给出：`[P级别] 简短标题`、文件与准确行号、对应规则/要求、触发条件、错误原因、证据（代码/测试/运行链接或复现步骤）、用户影响、最小修复方案、需要的验证。明确区分**已确认缺陷 / 覆盖缺口 / 待复现风险**。不得将历史问题冒充本PR引入；既有缺口单列，不强加到无关PR。

- P0：严重安全风险、数据完整性风险；紧急报告，不合并。
- P1：核心功能故障、重大逻辑错误；修复后再审。
- P2：一般Bug、兼容性及代码质量问题；按风险和批准范围处理。
- P3：体验优化、可维护性及未来功能建议；单独记录，未来功能不自动实施。

未发现问题时说明检查范围与限制，不写“产品没有问题”。P0/P1未解决、适用必检项失败/未验证或最新提交CI未成功，不宣称可验收；由用户决定后续处理和最终合并。规则文件和PR模板是审核指导，不等于GitHub已强制执行，也不等于Codex服务已连接。

## PR review, repair and human approval

角色：开发AI负责实现和修复；GitHub Actions负责独立运行检查；Codex Code Review负责独立审核并提供意见；用户拥有方案审批、合并及回退决定权。审核AI不改代码，以下有限修复由开发AI执行。

1. 每次任务先读适用需求/规则和已有项目日志、复现问题、说明实施方案及文件；获准范围内完成实现与本地测试后，提交独立分支并创建/更新PR。
2. 收集同一最新head SHA的CI和Codex审核结果，再按“已确认问题/可能风险/优化建议”及P0—P3分类，给出原因、影响、证据和最小方案。没有回应、Running、取消、失败或未运行不得报通过；AI无发现不等于无Bug。
3. 用户已允许在任务内自动修复：仅限已确认、低风险、当前批准需求内且方案明确的Bug，必须同时满足。架构重构、大范围改动、数据丢失/安全风险/破坏性操作、改变原需求、方案不确定或连续尝试仍无进展，立即停下相关修改并报告方案，等用户批准。严重程度不能代替风险判断；历史缺陷不因本次审核被重新发现就自动纳入批准范围。
4. **持续修复，不设轮次授权门槛：**用户已明确批准以后不因修复轮数重复请求授权。批准需求内、低风险且方案明确的已确认Bug持续完成修复与复查，解决并验证通过即停止；不要求必须执行十轮，不靠新PR/新对话重置历史。每轮复现→最小修复→相关回归与全量本地检查→更新PR→收齐同head CI和Codex审核终态，再决定下一轮。保留累计轮数和问题记录；连续无进展须重新定位原因并调整方案，不能机械重试。费用/调用上限、重大需求变化、高风险及合并审批分别遵守已有授权，不把免轮次审批扩张为这些权限。
5. 不删测试、弱化断言、跳过检查、加continue-on-error或clear数据来制造绿灯。已标明用途的隔离工作流故障测试可先验证红灯再恢复正确配置；保留故障证据，原测试不改。
6. 现有工具仅自动触发CI和已配置的Codex审核。反馈收集、风险判断、轮数记录、持续修复和聊天汇报由活动中的开发AI任务执行；任务结束不会自动在后台继续。缺少运行任务或自动审核结果时如实列出需人工/开发AI触发的步骤，不宣称无人值守完整循环已实现，不自行开定时任务或给外部机器人修复指令。

### Chat delivery and project log

直接在Codex对话中简报，使用：**【PR】【CI】【AI审核】【问题原因】【解决方案】【实际改动】【复查】【待我审批】**。CI写通过/失败/未运行、不适用和最新SHA；AI写问题来源、分类与覆盖边界；建议与已实际完成的修改分开；复查写审查轮次、自动修复累计轮数、额外授权范围及遗留项。不重复完整代码和长日志，不每轮创建Markdown报告。

### R1 / R2 / R3 full audits and subsequent repair reviews

- PR编号不是审查轮次。每个产品修复PR的前三轮（R1、R2、R3）均必须对各自固定head执行独立全仓库审查：列出自有源码、后端、内容/配置、测试、CI及需求的覆盖清单；排除依赖/生成文件须注明。逐项检查当前版本MD、用户验收稿与历史问题，并寻找清单外缺陷。记录执行者、任务/运行链接、SHA与未验证范围。既有全仓审查只有明确记录基线及本PR完整差异后才能复用；过往差异审核不追认为R1。
- 默认GitHub Codex Review不冒充全仓库审查。另建不继承开发聊天的只读审查任务，提供用户需求、规则、固定代码和复现证据；开发者的实现理由/通过声明不是验收证据。区分独立审核、开发自检与用户人工发现。无法核实记忆隔离时不承诺绝对零记忆。
- R1真实页面/设备检查按适用要求执行；源码、假DOM及CI绿灯不能代替布局、音频许可、焦点/滚动实测。未测项明确列出，不能把文件遍历称为全面验收通过。
- R4起检查本轮修改及受影响调用/数据/旧功能；无需无理由重复全仓审查，影响扩大时相应扩审。所有轮次的CI均保留全量既有检查。每轮绑定SHA、CI与审核终态；只推送不算完成一轮。审查轮次与自动修复轮数分开记录；历史差异审查不追认为第二次全仓，缺少时补做并如实记录。
- 沿用稳定问题ID：每轮明确未解决、已修待验证、已验证解决、待复现、用户批准延期。旧问题不因后续只审差异而消失；无新证据不重复长篇描述，但汇报保留状态。不自动修复审查发现的范围外问题。
- 每项分栏：来源/证据状态；产品分类M重大（功能/数据/安全/验收阻断等细分）、E体验（排版/阅读/反馈/交互等细分）、P已有明确后续规划（引用具体版本条款）；用户排期与技术P0—P3独立，不能把用户“P0优先修”误写成已证实严重安全故障。注明既有/新增/回归、归属版本及批准状态、是否阻断、理想状态、最小方案/风险与验证。
- 积分按用户口径M=2、E=1、P=1，待复现或分类有争议的单列待确认，不冒充已确认缺陷；同一根因/跨轮复现不重复计分，拆分问题须说明去重。积分不是完成率/质量满分，最终由用户确认。未来版本无依据不得硬归类；提案不等于批准开工。

先定位并读已有《项目版本进度日志.md》，不创建重复日志。每次先更新“现在正在做什么”，最终提交人工审核前集中更新一次PR摘要：编号/名称/分支/链接、目标和变更、最终CI与AI问题、修复轮数/处理、待审批状态。详细轮次保留在PR/聊天和原始工具证据，不每轮反复改日志。用户明确决定后再更新审批、合并/回退的实际状态；未知/未发生的不预填。远程审核无法访问私人日志时，在PR描述提供无敏感信息摘要，不把私人日志推上公共仓库。

### Human decision gate

最终合并决定权属于用户。用户明确说“验证通过、同意合并”或同等含义的指令后，允许Codex代为执行对应已验收PR的合并，无需用户本人点击；这不授权任何未批准的PR或后续产品变更。执行前核对批准范围、最新head及其CI/审核结果，使用expected head SHA防止合并未经审核的更新。不启用GitHub自动合并；批准修改、进入下一轮、CI/Review通过或沉默均不等于合并授权。用户批准合并同时允许合并后原publish.yml自动部署；必须核对部署实际成功及公开网址加载本轮版本，再分别记录合并和上线结果。回退、强推、删除分支等高风险操作仍须对应的明确授权。

结束时列明“适合提交人工审批”与尚缺检查；不因CI绿灯或AI无重大问题直接合并。用户可以A批准合并、B继续修改、C暂缓、D拒绝并保留原版、E要求回退指定版本。未经明确批准不合并main、不直接修改main、不回退main、不关闭/删除待审核PR或保留中的分支、不删重要文件、不强推。拒绝本次修改不等于删除PR/分支授权。用户批准且完成PR合并后，允许原publish.yml自动部署；不得关闭该正常机制或绕过PR审核发布未经批准的功能，不能自行手动触发正式发布。回退前须另说明范围、目标提交及可能丢失的改动，取得用户针对该回退的确认，优先可追踪的非破坏性方式。

### Mandatory PR manual acceptance preview

每次交付PR临时预览网站前，必须完成本次修改的测试准备及真实入口验证；这属于交付必检项，缺失时不得称“可直接测试”。

1. 根据批准的修复问题，提前准备必要测试数据、初始状态和访问入口。依赖词表、学习记录或前置步骤时，由开发AI创建或加载，不让用户手动准备。
2. 预览不必展示所有未修改功能，但必须提供本次修改的完整验证路径，包括适用的提交、结果、重练及恢复步骤；不得以静态结果截图代替可操作路径。
3. 交付前，使用与用户相同的预览入口实际打开目标场景，并完成本次验证操作。确认使用的是本轮代码、内容可用、按钮可操作、必要音频/资源可达。预置样本不证明任意新词可用，局部验证不等于全流程通过。
4. 测试数据与正式数据隔离，不覆盖、清空或污染用户学习记录。使用明确标记的测试数据；临时场景加载器只能存在于隔离预览，不能进入产品构建、公共仓库或正式部署。不得为方便预览放宽内容核对或评分条件。
5. 环境限制、尚未验证内容、是否仅本机可用及服务停止后不可访问等条件，须在交付前说明；不能将本机链接称为永久线上分支预览。无法提供完整条件时明确标为阻塞，不报告可验收。
6. 仅在Codex聊天简短提供：预览链接、已准备数据，以及逐项测试表（编号、验证点、操作、预期结果、未验证项）；用户通过/失败按原编号记录，不能省略测试表或预填用户验收。不额外创建报告文件。沿用现有人工合并审批和项目日志要求，用户的局部测试结论不能扩写为整版验收或合并批准。

### 用户确认的文字生成返工流程（2026-12-05）
Flash 负责生成及修订全部教学文字，Plus 负责独立审核及复审。拒绝时将具体字段、错误原因和修改建议交回 Flash，不能仅返回待核对状态，更不能由 Plus 自己生成后自审。通过后才可进入学习。首次生成审核为第1轮，最多3次返工；第4轮仍失败必须保存每轮原稿、模型/用量、审核结论与时间并明确报告用户排查，不再重复付费滚动。同稿或循环重复提前停止并报告。重启及重复点击复用已保存结果。模型切换另需用户同意；不增加预算、不自动合并或部署。
