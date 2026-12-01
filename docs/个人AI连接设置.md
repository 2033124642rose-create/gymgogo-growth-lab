# 个人AI连接设置

## 用户怎么使用

首页点击“AI设置”。普通三关知识挑战支持两种来源：

- 本地Ollama：填写本机地址和已安装模型名称。模型计算发生在访客自己的设备，网页直接连接本机，不由Cloudflare访问localhost。不上传本地模型问答至网站AI服务。需安装Ollama和模型，并允许该网站来源。
- 云端API：选择百炼、DeepSeek或OpenAI官方接口，填写自己的Key及模型名。Key通过HTTPS交给网站服务端，网站能为调用模型而解密使用；只应对信任的网站提供Key。只支持列出的官方接口，拒绝任意代理地址以防SSRF。

保存时不调用模型、不查询余额。游戏原有出题、语义判题及怪兽反馈规则复用同一个问答引擎。对于完全匹配参考的答案，原引擎可能直接判定，不一定新增模型请求；不会人为增加调用。

刷新、重新访问保留选择；云端Key使用AES-GCM加密后保存在当前浏览器HttpOnly、Secure、SameSite=Strict Cookie，最长一年。不明文写入localStorage、不写进源码、不回显。localStorage仅保存模型、地址等非敏感偏好和本地模型问答状态。无账号，不跨设备同步；清除浏览器数据、Cookie到期、服务端密钥变更后需重新设置。

更改AI来源或模型后请重新创建挑战。旧挑战的凭据绑定连接ID，不能带到另一套服务继续调用。个人API失效、额度不足或本地连接失败时不会自动使用网站的Key。未设置个人配置时，原网站默认服务行为不变。

本次设置针对普通三关模式；怪兽彩蛋答题复活保留原有固定本地模型规则，没有擅自改玩法。

## 连接本机Ollama

1. 在当前设备安装Ollama并下载所选模型。网页不自动下载大模型。
2. Ollama的OLLAMA_ORIGINS应允许当前网站的精确来源，例如 https://gymgogo-growth-lab.pages.dev。Preview必须允许其精确预览来源。本机开发允许 http://127.0.0.1:5174。设置后重启Ollama。
3. 不要使用*放开所有来源，也不必向公网暴露11434端口。
4. 在页面点击“检查本地连接”，仅请求/api/tags，不执行模型推理。浏览器提示本地网络权限时，由用户主动授权。
5. 浏览器可能阻止HTTPS网页访问本机HTTP，手机localhost也不等于电脑地址。页面会明确提示，不假装所有浏览器均可用。需要新版支持Web Locks的浏览器来避免多标签重复请求。失败可主动改为云端API。

官方依据：[Ollama FAQ](https://docs.ollama.com/faq)、[Chrome Local Network Access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)。本轮未在真实公网浏览器连接Ollama验收。

## 维护者：公网发布前必须配置

本轮只改E盘源码；未部署、未修改生产资源、未调用真实模型。

1. Pages Production及需要验收的Preview：设置Secret `PERSONAL_AI_CONFIG_SECRET`，使用密码管理器生成至少64字符的高熵随机值。不得填入VITE_变量，不得提交Git。Preview和Production应使用不同Secret。
2. Pages普通变量 `PERSONAL_AI_ENABLED=true`，保留原 `QUIZ_SERVICE` Service Binding。
3. 独立问答Worker普通变量 `PERSONAL_AI_ENABLED=true`。保留原SOURCE_HASH_SECRET、QUIZ_BUDGET SQLite绑定，不改网站原有Key及预算。
4. 先部署向后兼容Worker，再部署Pages。使用原项目，不能为本功能新建替代网站。此文档不是部署授权；需负责人验收授权后执行。
5. Wrangler配置若后续管理这些变量，需要同步配置，避免部署覆盖控制台值。代码缺少上述配置时个人API安全关闭；本地模型选择仍可保存。

个人接口：`/api/ai-settings`（GET/POST/DELETE），`/api/personal-quiz/*`（状态/会话/出题/判题等）。所有配置更改及问答POST校验同源；不提供读取Key接口，日志不输出Key。服务商目标只允许固定官方HTTPS端点，禁止重定向。

个人API使用自己的Key，不占用网站原 `global-budget-v1` 账本。复用同一个Durable Object类，在独立对象名下保管访客会话和计数，不增加数据库或迁移。Key只随Pages到私有Worker的服务绑定请求传递，不写进DO状态或D1。

独立的个人API准入账本上限：累计1000、每日300、单来源每日60、每分钟10；重复请求也保守占用准入次数，不自动退款。访客自身会话仍有幂等、防重复调用及每题重试限制。该准入次数不是实际模型调用次数或账单金额上限，不能代替用户在供应商设置费用限制。同一网络共享来源限额；更换网络仍受全站累计限制。原站预算和Key不变。

本机Vite自动建立已忽略的 `.local/personal-ai-cookie-key` 作为本机Cookie加密密钥，重启保留；不要分发此文件。它不是用户API Key。云端必须用Cloudflare Secret，绝不复用本机开发加密密钥。

## 验收边界

自动测试用Mock；本地workerd验证Pages转发与SQLite对象、不同Key隔离、幂等和限流，不能冒充真实供应商或公网验收。需要后续真人验证自己的API Key，以及HTTPS页面连接本机Ollama的权限和跨域行为。未验证模型余额或付费保护，不作免费承诺。

本轮验证结果（2026-12-01）：63个测试文件、529项自动测试全部通过；类型检查、生产构建和Pages Functions离线编译通过。可见浏览器验收了保存、刷新保留与清除个人偏好。未填写真实Key、未调用真实模型、未部署。旧的本机专用设置模块已移除；保留原源码压缩包及本地回滚备份。

## 2026-12-01 生产发布

已按用户授权通过Wrangler更新原Pages Production（4b11c9f6-f36e-4e8d-afe7-2ba692d0f7db），Worker版本ac13caf2-96ed-485f-a0e3-4615bc7470f9。原域名不变。新增配置加密Secret，保留原有后台Secret、D1与服务绑定。真实模型调用0次。源码包无.git，本轮未同步GitHub。HTTP检查被Cloudflare1010拦截，浏览器调试连接不可用，公网个人API保存与真实模型仍待用户浏览器验收，不能宣称已通过。
