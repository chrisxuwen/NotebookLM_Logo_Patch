# AI API集成实现

<cite>
**本文引用的文件**
- [services/gemini.ts](file://services/gemini.ts)
- [services/pdf.ts](file://services/pdf.ts)
- [App.tsx](file://App.tsx)
- [types.ts](file://types.ts)
- [package.json](file://package.json)
- [README.md](file://README.md)
- [index.tsx](file://index.tsx)
- [metadata.json](file://metadata.json)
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
10. [附录](#附录)

## 简介
本项目通过 @google/genai SDK 集成 Gemini 图像模型，实现对 PDF 页面右下角“NotebookLM”标志的精准去除。系统采用“补丁模式”，仅对页面右下角的局部区域进行处理，从而在保证其余内容完全一致的前提下完成去标操作。前端负责 PDF 解析、图像提取与合成，后端服务封装了 Gemini 的调用流程，确保请求体结构正确、响应解析可靠，并在出现无效密钥时进行明确提示。

## 项目结构
项目采用前端单页应用（React）+ 服务层模块化设计：
- 前端入口与状态管理：index.tsx、App.tsx、types.ts
- 业务服务层：
  - 图像与PDF处理：services/pdf.ts
  - Gemini API 调用：services/gemini.ts
- 依赖与元信息：package.json、metadata.json、README.md

```mermaid
graph TB
subgraph "前端"
IDX["index.tsx<br/>应用入口"]
APP["App.tsx<br/>主界面与流程编排"]
TYPES["types.ts<br/>类型定义"]
end
subgraph "服务层"
PDF["services/pdf.ts<br/>PDF转图/补丁提取/合成/PDF生成"]
GEMINI["services/gemini.ts<br/>Gemini图像处理调用"]
end
subgraph "外部依赖"
GENAI["@google/genai<br/>SDK"]
JSPDF["jspdf<br/>PDF生成"]
PDFJS["pdfjsLib<br/>PDF渲染"]
end
IDX --> APP
APP --> PDF
APP --> GEMINI
APP --> TYPES
PDF --> PDFJS
GEMINI --> GENAI
APP --> JSPDF
```

图表来源
- [index.tsx](file://index.tsx#L1-L17)
- [App.tsx](file://App.tsx#L1-L304)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [package.json](file://package.json#L1-L25)

章节来源
- [index.tsx](file://index.tsx#L1-L17)
- [App.tsx](file://App.tsx#L1-L304)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [package.json](file://package.json#L1-L25)

## 核心组件
- removeLogoFromImage：封装 Gemini 图像处理调用，接收 Base64 图像与 MIME 类型，返回清洗后的图像数据。
- PDF 处理链路：提取页面为高分辨率图像、按 16:9 比例裁剪右下角补丁、调用 Gemini 清洗、将补丁回贴到原图、重新生成 PDF。
- 应用状态与进度：通过状态机与进度对象驱动用户界面反馈。

章节来源
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [App.tsx](file://App.tsx#L1-L304)
- [types.ts](file://types.ts#L1-L43)

## 架构总览
整体流程分为四步：
1. 选择并校验 API Key
2. 将 PDF 解析为高分辨率 16:9 画面
3. 提取右下角补丁（保持 16:9），发送至 Gemini 清洗
4. 将清洗后的补丁回贴到原图，生成最终 PDF

```mermaid
sequenceDiagram
participant U as "用户"
participant UI as "App.tsx"
participant PDF as "services/pdf.ts"
participant G as "services/gemini.ts"
participant SDK as "@google/genai"
U->>UI : 上传PDF并点击开始
UI->>UI : 校验API Key
UI->>PDF : extractPagesAsImages(file)
PDF-->>UI : 高分辨率图像数组
loop 每一页
UI->>PDF : getBottomRightPatch(page)
PDF-->>UI : 补丁图像(16 : 9)
UI->>G : removeLogoFromImage(patch, 'image/png')
G->>SDK : generateContent(模型 : gemini-2.5-flash-image)
SDK-->>G : 响应(候选+图像数据)
G-->>UI : 清洗后的补丁(Base64)
UI->>PDF : applyPatchToImage(original, cleanedPatch, x,y,w,h)
PDF-->>UI : 合成后的页面
end
UI->>PDF : createPdfFromImages(pages)
PDF-->>UI : 最终PDF Blob
UI-->>U : 下载结果
```

图表来源
- [App.tsx](file://App.tsx#L52-L119)
- [services/pdf.ts](file://services/pdf.ts#L11-L159)
- [services/gemini.ts](file://services/gemini.ts#L4-L68)
- [package.json](file://package.json#L12-L16)

## 详细组件分析

### 组件A：removeLogoFromImage 函数（Gemini 图像处理）
该函数负责：
- 初始化 @google/genai 客户端
- 构造请求体 contents.parts，包含图像数据与文本提示词
- 设置 imageConfig.aspectRatio 为 16:9，与补丁提取保持一致
- 解析响应，提取清洗后的图像数据并返回

```mermaid
flowchart TD
Start(["函数入口"]) --> Init["初始化 @google/genai 客户端"]
Init --> BuildPrompt["构造提示词(去除Logo并保持周围不变)"]
BuildPrompt --> BuildReq["构建请求体:<br/>model='gemini-2.5-flash-image'<br/>contents.parts=[inlineData,text]"]
BuildReq --> CallAPI["调用 generateContent()"]
CallAPI --> Resp{"响应有效且包含候选?"}
Resp -- 否 --> ThrowErr["抛出错误(无候选或缺失内容)"]
Resp -- 是 --> ParseParts["遍历候选.content.parts"]
ParseParts --> HasImg{"是否包含 inlineData?"}
HasImg -- 否 --> Reason["拼接 text 内容作为原因"]
Reason --> NoImg{"仍无图像数据?"}
NoImg -- 是 --> ThrowErr2["抛出错误(未返回图像)"]
NoImg -- 否 --> ReturnBase64["拼接 data URI 并返回"]
HasImg -- 是 --> ReturnBase64
ReturnBase64 --> End(["函数退出"])
ThrowErr --> End
ThrowErr2 --> End
```

图表来源
- [services/gemini.ts](file://services/gemini.ts#L4-L68)

章节来源
- [services/gemini.ts](file://services/gemini.ts#L4-L68)

#### 请求体结构与 contents.parts 组合
- 模型名称：gemini-2.5-flash-image
- contents.parts 数组包含两类元素：
  - inlineData：包含 data 与 mimeType 字段，其中 data 来自 Base64 字符串的 data URI 数据部分
  - text：包含具体的提示词，指导模型执行去标与无缝填充
- imageConfig.aspectRatio 设置为 16:9，确保与补丁提取时的比例一致，避免模型误判或缩放失真

章节来源
- [services/gemini.ts](file://services/gemini.ts#L10-L31)

#### Base64 与 data URI 处理
- 输入参数 base64Image 为标准 data URI（例如 data:image/png;base64,...）
- 函数通过分割逗号并取第二段，得到纯 Base64 数据，再将其注入 inlineData.data
- 返回值同样以 data URI 形式返回，便于后续直接用于 Canvas 或下载

章节来源
- [services/gemini.ts](file://services/gemini.ts#L16-L20)
- [services/gemini.ts](file://services/gemini.ts#L45-L49)

#### 响应解析与错误处理
- 若响应没有候选或候选内容为空，抛出明确错误
- 遍历 candidate.content.parts，优先查找 inlineData；若只有 text，则拼接为原因信息
- 若最终未找到图像数据，根据是否有原因信息输出不同错误提示
- 对特定错误（如“Requested entity was not found”）转换为“API_KEY_INVALID”，以便上层 UI 显示友好提示

章节来源
- [services/gemini.ts](file://services/gemini.ts#L33-L67)

### 组件B：PDF 处理链路（补丁模式）
该链路由三个步骤组成：
1) extractPagesAsImages：将 PDF 每一页渲染为高分辨率图像，并强制置于 16:9 画布中，保证文字清晰度与比例一致
2) getBottomRightPatch：从右下角截取 30% 宽度的矩形区域，高度按 16:9 计算，形成补丁
3) applyPatchToImage：将清洗后的补丁回贴到原图对应位置，实现“只改角落，其余完全保留”

```mermaid
flowchart TD
PStart["输入: PDF 文件"] --> Extract["extractPagesAsImages()<br/>渲染每页为高分辨率图像(16:9)"]
Extract --> Loop{"逐页处理"}
Loop --> Patch["getBottomRightPatch()<br/>右下角补丁(16:9)"]
Patch --> Clean["removeLogoFromImage()<br/>调用Gemini清洗补丁"]
Clean --> Merge["applyPatchToImage()<br/>回贴补丁到原图"]
Merge --> Next{"还有页面?"}
Next -- 是 --> Loop
Next -- 否 --> PDFOut["createPdfFromImages()<br/>生成最终PDF"]
PDFOut --> PEnd["输出: PDF Blob"]
```

图表来源
- [services/pdf.ts](file://services/pdf.ts#L11-L159)
- [services/gemini.ts](file://services/gemini.ts#L4-L68)
- [App.tsx](file://App.tsx#L68-L118)

章节来源
- [services/pdf.ts](file://services/pdf.ts#L11-L159)
- [App.tsx](file://App.tsx#L68-L118)

#### 补丁尺寸与比例一致性
- 补丁宽度为原图宽度的 30%，高度按 16:9 计算，确保与 imageConfig.aspectRatio 一致
- 这种一致性有助于模型更准确地理解目标区域，减少边缘干扰

章节来源
- [services/pdf.ts](file://services/pdf.ts#L65-L91)

### 组件C：应用状态与重试机制
- 使用 AppStatus 枚举管理 UI 状态（空闲、加载、处理、完成、错误、需要API Key）
- 使用 ProcessingProgress 对象记录总页数、当前页、消息
- 对 Gemini 调用失败支持最多两次重试，重试间隔随尝试次数递增
- 当检测到 API_KEY_INVALID 时，引导用户重新选择有效的 API Key

章节来源
- [types.ts](file://types.ts#L1-L43)
- [App.tsx](file://App.tsx#L1-L304)

## 依赖关系分析
- @google/genai：提供 generateContent 接口，用于调用 gemini-2.5-flash-image 模型
- jspdf：将处理后的页面图像重新写入 PDF
- pdfjsLib：渲染 PDF 页面为图像，支持高分辨率输出与 16:9 画布布局

```mermaid
graph LR
GEMINI["services/gemini.ts"] --> SDK["@google/genai"]
PDFPROC["services/pdf.ts"] --> PDFJS["pdfjsLib"]
PDFPROC --> JSPDF["jspdf"]
APP["App.tsx"] --> PDFPROC
APP --> GEMINI
```

图表来源
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [package.json](file://package.json#L12-L16)

章节来源
- [package.json](file://package.json#L12-L16)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)

## 性能考量
- 高分辨率渲染：PDF 解析阶段使用较高缩放系数，确保去标后边缘平滑
- 局部处理：仅对右下角补丁进行清洗，显著降低模型推理成本与时间
- 重试策略：对偶发性错误进行有限重试，平衡稳定性与等待时间
- 16:9 一致性：统一比例减少模型额外计算与误差

## 故障排查指南
- API 密钥无效
  - 现象：收到“API_KEY_INVALID”错误
  - 处理：通过 UI 引导用户重新选择有效密钥
  - 参考路径：[App.tsx](file://App.tsx#L97-L101)、[services/gemini.ts](file://services/gemini.ts#L63-L67)
- 无候选或响应为空
  - 现象：抛出“未提供任何候选”或“响应缺少内容”的错误
  - 处理：检查提示词是否清晰、图像质量是否足够、网络是否稳定
  - 参考路径：[services/gemini.ts](file://services/gemini.ts#L33-L41)
- 未返回图像数据
  - 现象：响应中仅有文本说明，无图像数据
  - 处理：确认模型版本与提示词匹配，必要时调整提示词或重试
  - 参考路径：[services/gemini.ts](file://services/gemini.ts#L42-L60)
- PDF 解析失败
  - 现象：页面渲染异常或空白
  - 处理：确认 PDF 文件可读、worker 资源加载成功、浏览器兼容性
  - 参考路径：[services/pdf.ts](file://services/pdf.ts#L1-L10)

章节来源
- [services/gemini.ts](file://services/gemini.ts#L33-L67)
- [App.tsx](file://App.tsx#L97-L101)
- [services/pdf.ts](file://services/pdf.ts#L1-L10)

## 结论
本项目通过“补丁模式”与 16:9 比例一致性，实现了对 PDF 页面右下角 NotebookLM 标志的高保真去除。前端负责 PDF 解析与合成，服务层封装 Gemini 调用，确保请求体结构正确、响应解析稳健，并对常见错误提供明确提示。该方案在保证内容完整性的同时，最大化提升处理效率与用户体验。

## 附录

### 实际请求/响应示例（概念性说明）
- 请求体要点
  - model：gemini-2.5-flash-image
  - contents.parts：
    - inlineData：data 为 Base64 数据，mimeType 为 image/png
    - text：包含去除 Logo 的具体指令
  - config.imageConfig.aspectRatio：16:9
- 响应要点
  - 候选列表至少包含一个候选
  - candidate.content.parts 中包含 inlineData（清洗后的图像数据）
  - 若仅返回文本，需结合 text 字段判断原因

章节来源
- [services/gemini.ts](file://services/gemini.ts#L10-L31)
- [services/gemini.ts](file://services/gemini.ts#L33-L60)

### 环境变量与部署
- 需要在本地环境设置 GEMINI_API_KEY
- 项目使用 Vite 开发服务器，安装依赖后即可运行

章节来源
- [README.md](file://README.md#L16-L21)
- [package.json](file://package.json#L1-L25)