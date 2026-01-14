# AI处理

<cite>
**本文引用的文件**
- [App.tsx](file://App.tsx)
- [services/gemini.ts](file://services/gemini.ts)
- [services/pdf.ts](file://services/pdf.ts)
- [types.ts](file://types.ts)
- [README.md](file://README.md)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能考量](#性能考量)
8. [故障排查指南](#故障排查指南)
9. [结论](#结论)

## 简介
本项目提供一个基于 Google Gemini 图像模型的“PDF 文档右下角 NotebookLM logo 移除”工具。其核心流程为：将 PDF 按高分辨率提取为 PNG 页面，仅对右下角 16:9 的小面积补丁进行目标化处理，再将修复后的补丁无缝拼回原图，最终生成新的 PDF。其中 removeLogoFromImage 函数负责调用 @google/genai SDK，向 Gemini 发送包含精确指令的提示词，并解析返回的图像数据。

## 项目结构
- 前端入口与状态管理：App.tsx 负责用户交互、状态切换、进度展示、错误处理以及重试机制。
- PDF 处理服务：
  - 提取页面为高分辨率 PNG：extractPagesAsImages
  - 从右下角裁剪 16:9 小补丁：getBottomRightPatch
  - 将修复后的补丁贴回原图：applyPatchToImage
  - 重新合成 PDF：createPdfFromImages
- Gemini 集成：removeLogoFromImage 使用 @google/genai SDK 调用模型，构造包含 inlineData 和文本提示的请求，并解析响应。
- 类型定义：AppStatus、ProcessingProgress、全局窗口扩展接口等。

```mermaid
graph TB
A["App.tsx<br/>前端控制流与重试"] --> B["services/pdf.ts<br/>PDF处理与补丁操作"]
A --> C["services/gemini.ts<br/>调用Gemini并解析响应"]
B --> D["extractPagesAsImages<br/>提取高分辨率页面"]
B --> E["getBottomRightPatch<br/>裁剪右下角补丁"]
B --> F["applyPatchToImage<br/>补丁回贴"]
C --> G["@google/genai SDK<br/>generateContent"]
A --> H["types.ts<br/>状态与类型定义"]
```

图表来源
- [App.tsx](file://App.tsx#L52-L126)
- [services/pdf.ts](file://services/pdf.ts#L11-L60)
- [services/pdf.ts](file://services/pdf.ts#L62-L91)
- [services/pdf.ts](file://services/pdf.ts#L93-L121)
- [services/gemini.ts](file://services/gemini.ts#L4-L69)
- [types.ts](file://types.ts#L2-L16)

章节来源
- [App.tsx](file://App.tsx#L1-L126)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [types.ts](file://types.ts#L1-L43)

## 核心组件
- removeLogoFromImage：接收 base64 图像补丁与 MIME 类型，构造包含 inlineData 与文本提示的请求，调用 generateContent 并解析候选结果，提取 inlineData 重组为完整 base64 返回。
- App.tsx 中的 processFile：按页循环，先提取补丁，再调用 removeLogoFromImage，失败时最多重试两次；若检测到 API_KEY_INVALID，则进入 API_KEY_REQUIRED 状态。
- PDF 服务：高分辨率提取、右下角补丁裁剪、补丁回贴、PDF 合成。

章节来源
- [services/gemini.ts](file://services/gemini.ts#L4-L69)
- [App.tsx](file://App.tsx#L52-L126)
- [services/pdf.ts](file://services/pdf.ts#L11-L159)

## 架构总览
整体工作流以“补丁模式”为核心：仅对右下角小区域进行编辑，其余内容保持原样，从而最大化保留字体与排版的一致性。

```mermaid
sequenceDiagram
participant U as "用户"
participant APP as "App.tsx"
participant PDF as "services/pdf.ts"
participant GEM as "services/gemini.ts"
participant SDK as "@google/genai SDK"
U->>APP : "选择PDF并点击处理"
APP->>APP : "检查API Key"
APP->>PDF : "extractPagesAsImages()"
loop 对每一页
APP->>PDF : "getBottomRightPatch()"
APP->>GEM : "removeLogoFromImage(补丁, 类型)"
GEM->>SDK : "generateContent(含inlineData+提示)"
SDK-->>GEM : "响应(候选+parts)"
GEM-->>APP : "返回修复后的补丁(完整base64)"
APP->>PDF : "applyPatchToImage(回贴)"
end
APP->>PDF : "createPdfFromImages()"
APP-->>U : "下载清理后的PDF"
```

图表来源
- [App.tsx](file://App.tsx#L52-L126)
- [services/pdf.ts](file://services/pdf.ts#L11-L60)
- [services/pdf.ts](file://services/pdf.ts#L62-L91)
- [services/pdf.ts](file://services/pdf.ts#L93-L121)
- [services/gemini.ts](file://services/gemini.ts#L4-L69)

## 详细组件分析

### removeLogoFromImage 函数详解
- 输入参数
  - base64Image：以 data URL 形式传入的图像补丁字符串（包含头部）
  - mimeType：图像 MIME 类型（如 image/png）
- 关键步骤
  - 初始化 GoogleGenAI 客户端，使用环境变量中的 API Key
  - 构造提示词：明确要求仅处理右下角补丁、移除指定 logo 及其图标、保持背景一致且不改动其他部分
  - 组装请求体：将 base64 数据拆分为纯 base64 字符串并放入 inlineData，同时附加文本提示
  - 设置模型与配置：使用 gemini-2.5-flash-image，并设置 imageConfig.aspectRatio 为 16:9 以匹配补丁比例
  - 调用 generateContent 并解析响应
    - 校验 candidates 是否存在
    - 遍历 candidate.content.parts，优先提取 inlineData 并重组为 data URL
    - 若未找到 inlineData，则收集 text 部分作为原因信息，抛出错误
  - 错误处理：捕获底层异常，若包含“Requested entity was not found”，转换为“API_KEY_INVALID”以便上层识别
- 输出
  - 返回修复后的完整 base64 图像字符串（data URL）

```mermaid
flowchart TD
Start(["函数入口"]) --> Init["初始化客户端与读取API Key"]
Init --> BuildPrompt["构造精确提示词"]
BuildPrompt --> BuildReq["组装请求体<br/>inlineData + text"]
BuildReq --> SetCfg["设置模型与图像配置"]
SetCfg --> CallAPI["调用generateContent"]
CallAPI --> CheckCandidates{"是否存在候选?"}
CheckCandidates -- 否 --> ThrowNoCandidate["抛出无候选错误"]
CheckCandidates -- 是 --> ParseParts["遍历content.parts"]
ParseParts --> HasInline{"是否包含inlineData?"}
HasInline -- 是 --> Rebuild["重组为data URL并返回"]
HasInline -- 否 --> CollectText["收集text作为原因"]
CollectText --> NoInlineErr["抛出无图像返回错误"]
ThrowNoCandidate --> CatchErr["捕获异常"]
NoInlineErr --> CatchErr
CatchErr --> DetectKey{"是否包含'entity not found'?"}
DetectKey -- 是 --> RaiseInvalid["抛出'API_KEY_INVALID'"]
DetectKey -- 否 --> Rethrow["重新抛出原错误"]
Rebuild --> End(["函数退出"])
Rethrow --> End
RaiseInvalid --> End
```

图表来源
- [services/gemini.ts](file://services/gemini.ts#L4-L69)

章节来源
- [services/gemini.ts](file://services/gemini.ts#L4-L69)

### App.tsx 中的重试与异常处理
- 重试机制
  - MAX_RETRIES = 2，对每一页的补丁处理循环最多重试两次
  - 每次重试前等待固定时间间隔（随尝试次数递增）
- 异常处理
  - 当捕获到 removeLogoFromImage 抛出的 "API_KEY_INVALID" 时，立即设置状态为 API_KEY_REQUIRED，并提示用户选择有效付费项目的 API Key
  - 其他错误：记录日志，设置通用错误消息，除非当前已是 API_KEY_REQUIRED，否则置为 ERROR 状态
- 进度与状态
  - 通过 AppStatus 与 ProcessingProgress 实时反馈处理阶段与百分比

```mermaid
sequenceDiagram
participant APP as "App.tsx"
participant PDF as "services/pdf.ts"
participant GEM as "services/gemini.ts"
APP->>PDF : "getBottomRightPatch()"
loop 尝试<=MAX_RETRIES
APP->>GEM : "removeLogoFromImage(补丁)"
alt 成功
APP->>PDF : "applyPatchToImage(回贴)"
APP-->>APP : "记录成功并继续下一页"
else 失败
APP-->>APP : "记录错误并准备重试"
opt API_KEY_INVALID
APP-->>APP : "设置状态为API_KEY_REQUIRED"
end
end
end
APP->>PDF : "createPdfFromImages()"
APP-->>APP : "完成或错误状态"
```

图表来源
- [App.tsx](file://App.tsx#L52-L126)

章节来源
- [App.tsx](file://App.tsx#L52-L126)
- [types.ts](file://types.ts#L2-L16)

### PDF 处理链路
- extractPagesAsImages：将 PDF 每一页渲染为高分辨率 PNG，确保 16:9 画布并居中放置，避免边缘裁切导致内容丢失
- getBottomRightPatch：从右下角裁剪 30% 宽度的矩形区域，高度按 16:9 保持比例，保证与模型配置一致
- applyPatchToImage：在原图上按原始坐标与尺寸覆盖修复后的补丁，实现无缝拼接
- createPdfFromImages：逐页写入 PDF，严格保持像素级尺寸与方向

章节来源
- [services/pdf.ts](file://services/pdf.ts#L11-L60)
- [services/pdf.ts](file://services/pdf.ts#L62-L91)
- [services/pdf.ts](file://services/pdf.ts#L93-L121)
- [services/pdf.ts](file://services/pdf.ts#L123-L159)

## 依赖关系分析
- App.tsx 依赖：
  - pdf.ts：页面提取、补丁裁剪、补丁回贴、PDF 合成
  - gemini.ts：调用 Gemini 并解析响应
  - types.ts：状态枚举与全局类型声明
- gemini.ts 依赖：
  - @google/genai：SDK 客户端与 generateContent 接口
  - 环境变量 API_KEY：用于初始化客户端
- pdf.ts 依赖：
  - jspdf：PDF 写入
  - pdfjsLib：PDF 解析与渲染

```mermaid
graph LR
APP["App.tsx"] --> P["services/pdf.ts"]
APP --> G["services/gemini.ts"]
G --> SDK["@google/genai SDK"]
P --> JSPDF["jsPDF"]
P --> PDFJS["pdfjsLib"]
APP --> T["types.ts"]
```

图表来源
- [App.tsx](file://App.tsx#L1-L126)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [types.ts](file://types.ts#L1-L43)

章节来源
- [App.tsx](file://App.tsx#L1-L126)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [types.ts](file://types.ts#L1-L43)

## 性能考量
- 补丁模式显著降低计算量：仅对右下角约 9% 的区域进行处理，提升吞吐并减少模型负担
- 高分辨率渲染：页面以较高缩放比例导出，保证回贴后文字清晰度
- 16:9 比例一致性：补丁与模型配置一致，有助于稳定输出
- 重试与退避：指数级延迟可缓解瞬时峰值与网络抖动影响

## 故障排查指南
- API Key 无效
  - 现象：抛出 "API_KEY_INVALID"，界面切换至 API_KEY_REQUIRED
  - 处理：打开密钥选择对话框，确保选择付费项目可用的密钥
- 无候选或无图像返回
  - 现象：提示“未返回图像”或“响应缺失内容”
  - 处理：检查提示词是否过于复杂；确认补丁尺寸与比例符合预期；重试或更换模型
- 网络波动或临时错误
  - 现象：偶发失败但重试后成功
  - 处理：利用内置重试与延迟机制；必要时检查网络与代理
- PDF 渲染异常
  - 现象：页面空白或尺寸异常
  - 处理：确认 PDF 正常；检查 pdfjsLib 加载路径；确保浏览器支持 Canvas

章节来源
- [App.tsx](file://App.tsx#L52-L126)
- [services/gemini.ts](file://services/gemini.ts#L4-L69)
- [README.md](file://README.md#L16-L20)

## 结论
该实现通过“补丁模式”精准定位并移除右下角 logo，配合严格的背景一致性约束与无缝回贴，实现了高质量的 PDF 文档去水印。前端采用明确的状态机与重试策略，后端以精简的提示词与规范的请求体保障模型输出稳定性。建议在生产环境中进一步增强日志与监控，以便快速定位异常并优化用户体验。