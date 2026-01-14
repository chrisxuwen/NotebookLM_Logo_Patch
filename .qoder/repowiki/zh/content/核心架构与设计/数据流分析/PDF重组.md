# PDF重组

<cite>
**本文引用的文件**
- [App.tsx](file://App.tsx)
- [services/pdf.ts](file://services/pdf.ts)
- [services/gemini.ts](file://services/gemini.ts)
- [types.ts](file://types.ts)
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
本文件系统性阐述“从处理后的图像重建PDF”的完整流程，重点围绕以下目标：
- 解释 createPdfFromImages 如何使用 jsPDF 创建符合 16:9 宽高比的横向 PDF 文档，包括页面初始化、addPage 的首页删除与后续页面添加逻辑，以及 addImage 的 FAST 压缩模式应用。
- 结合 App.tsx 中 finalProcessedPages 数组的传递过程，说明图像数据如何被逐页写入 PDF 并最终生成 Blob 对象。
- 说明 applyPatchToImage 在合成阶段的作用：如何将 AI 处理后的补丁精准覆盖回原始图像的右下角坐标（x, y），确保其余内容完全保留。

## 项目结构
该项目采用按功能模块划分的组织方式，核心逻辑集中在服务层与入口组件中：
- 入口组件负责用户交互、状态管理与流程编排。
- 服务层提供 PDF 页面提取、图像补丁提取与合成、AI 图像修复调用等能力。
- 类型定义统一了状态与进度信息。

```mermaid
graph TB
subgraph "前端界面"
A["App.tsx<br/>状态管理与流程编排"]
end
subgraph "服务层"
S1["services/pdf.ts<br/>PDF页面提取/补丁提取/合成/PDF生成"]
S2["services/gemini.ts<br/>调用Gemini模型进行图像修复"]
end
subgraph "类型定义"
T["types.ts<br/>AppStatus/ProcessingProgress等"]
end
A --> S1
A --> S2
A --> T
```

图表来源
- [App.tsx](file://App.tsx#L1-L120)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [types.ts](file://types.ts#L1-L43)

章节来源
- [App.tsx](file://App.tsx#L1-L120)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [types.ts](file://types.ts#L1-L43)

## 核心组件
- App.tsx：负责文件选择、状态切换、进度展示、调用 PDF 提取与重建，并在完成后提供下载。
- services/pdf.ts：
  - extractPagesAsImages：将 PDF 每一页渲染为高分辨率 PNG，强制 16:9 横向画布并居中显示，返回每页的 base64 数据。
  - getBottomRightPatch：从右下角提取 16:9 比例的方形补丁区域，返回补丁图与坐标尺寸。
  - applyPatchToImage：将清洗后的补丁覆盖回原图的指定坐标，实现局部替换。
  - createPdfFromImages：使用 jsPDF 将处理后的图像逐页写入 PDF，严格控制页面宽高比与压缩策略。
- services/gemini.ts：调用 Gemini 图像模型对补丁进行去水印处理，返回清洗后的补丁图。
- types.ts：定义应用状态与进度接口。

章节来源
- [App.tsx](file://App.tsx#L1-L120)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)
- [types.ts](file://types.ts#L1-L43)

## 架构总览
整体流程分为四步：
1) PDF 页面提取与高分辨率渲染（16:9 横向容器）
2) 右下角补丁提取与局部清洗
3) 补丁合成回原图（保持其余内容不变）
4) 逐页写入 PDF 并输出 Blob

```mermaid
sequenceDiagram
participant U as "用户"
participant C as "App.tsx"
participant P as "services/pdf.ts"
participant G as "services/gemini.ts"
participant J as "jsPDF"
U->>C : 上传PDF并触发处理
C->>P : extractPagesAsImages(file)
P-->>C : 返回每页高分辨率PNG(base64)
loop 遍历每一页
C->>P : getBottomRightPatch(page)
P-->>C : 返回右下角补丁与(x,y,width,height)
C->>G : removeLogoFromImage(patch, 'image/png')
G-->>C : 返回清洗后的补丁
C->>P : applyPatchToImage(original, cleanedPatch, x, y, w, h)
P-->>C : 返回合成后的页面
end
C->>P : createPdfFromImages(finalProcessedPages)
P->>J : 初始化PDF(横向,像素单位,压缩)
loop 遍历每页
P->>J : deletePage(1)仅首页
P->>J : addPage([w,h],'l')
P->>J : addImage(data,'PNG',0,0,w,h,undefined,'FAST')
end
J-->>P : 输出Blob
P-->>C : 返回Blob
C-->>U : 提供下载
```

图表来源
- [App.tsx](file://App.tsx#L52-L118)
- [services/pdf.ts](file://services/pdf.ts#L10-L59)
- [services/pdf.ts](file://services/pdf.ts#L64-L90)
- [services/pdf.ts](file://services/pdf.ts#L95-L121)
- [services/pdf.ts](file://services/pdf.ts#L123-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)

## 详细组件分析

### 组件一：PDF页面提取与高分辨率渲染（16:9横向）
- 目标：将 PDF 每一页渲染为高分辨率 PNG，并强制 16:9 横向画布，保证输出 PDF 的页面比例一致。
- 关键点：
  - 使用 PDF.js 获取页面视口并设置高倍数缩放以提升清晰度。
  - 计算目标画布尺寸，使原始内容在 16:9 画布中水平或垂直留白居中。
  - 渲染时使用平滑质量与白色背景填充，避免透明底导致的叠加问题。
  - 将每页渲染为 PNG base64 字符串，便于后续处理与 PDF 写入。

```mermaid
flowchart TD
Start(["开始"]) --> Load["读取PDF并获取每页视口"]
Load --> Compute["计算目标宽高与偏移<br/>满足16:9且内容居中"]
Compute --> Render["在Canvas上渲染页面并填充背景"]
Render --> Encode["转为PNG base64"]
Encode --> Next{"还有下一页？"}
Next --> |是| Load
Next --> |否| End(["结束"])
```

图表来源
- [services/pdf.ts](file://services/pdf.ts#L10-L59)

章节来源
- [services/pdf.ts](file://services/pdf.ts#L10-L59)

### 组件二：右下角补丁提取（16:9比例）
- 目标：从每页右下角提取固定比例的方形补丁，用于局部清洗，减少模型负担并提高精度。
- 关键点：
  - 补丁宽度为页面宽度的 30%，高度按 16:9 比例计算，确保与页面渲染一致。
  - 计算右下角起始坐标 (x, y)，并在新画布上裁剪出补丁。
  - 返回补丁图与坐标尺寸，供后续清洗与合成使用。

```mermaid
flowchart TD
S(["输入页面base64"]) --> Load["加载图像"]
Load --> Calc["计算补丁宽高与右下角坐标"]
Calc --> Crop["在新画布上裁剪补丁"]
Crop --> Out["输出补丁base64与(x,y,w,h)"]
```

图表来源
- [services/pdf.ts](file://services/pdf.ts#L64-L90)

章节来源
- [services/pdf.ts](file://services/pdf.ts#L64-L90)

### 组件三：AI补丁清洗（Gemini模型）
- 目标：仅对右下角补丁进行清洗，确保其他内容 100% 不变。
- 关键点：
  - 调用 Gemini 图像模型，传入补丁与明确提示，要求只处理该区域。
  - 返回清洗后的补丁图（base64），随后由合成步骤覆盖回原图。

```mermaid
sequenceDiagram
participant C as "App.tsx"
participant G as "services/gemini.ts"
C->>G : removeLogoFromImage(patch, 'image/png')
G-->>C : 返回清洗后的补丁
```

图表来源
- [services/gemini.ts](file://services/gemini.ts#L1-L69)

章节来源
- [services/gemini.ts](file://services/gemini.ts#L1-L69)

### 组件四：补丁合成回原图（精准覆盖）
- 目标：将清洗后的补丁覆盖到原图的右下角坐标处，确保其余内容完全保留。
- 关键点：
  - 先绘制原图，再在指定坐标与尺寸上绘制补丁，实现无损覆盖。
  - 返回合成后的页面 base64，供 PDF 重建使用。

```mermaid
flowchart TD
A["原图base64"] --> L1["加载原图"]
B["补丁base64"] --> L2["加载补丁"]
L1 --> Canvas["创建画布并设置尺寸"]
L2 --> Canvas
Canvas --> DrawOrig["绘制原图"]
DrawOrig --> DrawPatch["在(x,y,w,h)绘制补丁"]
DrawPatch --> Output["输出合成后页面base64"]
```

图表来源
- [services/pdf.ts](file://services/pdf.ts#L95-L121)

章节来源
- [services/pdf.ts](file://services/pdf.ts#L95-L121)

### 组件五：PDF重建（16:9横向，逐页写入，FAST压缩）
- 目标：使用 jsPDF 将处理后的图像逐页写入 PDF，严格控制页面宽高比与压缩策略。
- 关键点：
  - 初始化 jsPDF，设置方向为横向、单位为像素、启用压缩。
  - 首页先删除默认空白页，再添加与图像同尺寸的新页面；后续页直接添加新页面。
  - 使用 addImage 并指定压缩模式为 FAST，以平衡体积与速度。
  - 最终输出 Blob，供下载使用。

```mermaid
sequenceDiagram
participant P as "services/pdf.ts"
participant J as "jsPDF"
P->>J : new jsPDF({orientation : 'l',unit : 'px',compress : true})
loop 遍历finalProcessedPages
P->>J : deletePage(1)仅首页
P->>J : addPage([w,h],'l')
P->>J : addImage(data,'PNG',0,0,w,h,undefined,'FAST')
end
J-->>P : output('blob')
```

图表来源
- [services/pdf.ts](file://services/pdf.ts#L123-L159)

章节来源
- [services/pdf.ts](file://services/pdf.ts#L123-L159)

### 组件六：App.tsx中的流程编排与结果输出
- 目标：串联上述所有步骤，维护状态与进度，并在完成后提供下载。
- 关键点：
  - 通过 extractPagesAsImages 获取高分辨率页面。
  - 对每页执行补丁提取、清洗、合成，得到 finalProcessedPages。
  - 调用 createPdfFromImages 生成 Blob，并提供下载按钮。

```mermaid
flowchart TD
U["用户上传PDF"] --> Call["processFile()"]
Call --> Extract["extractPagesAsImages(file)"]
Extract --> Loop{"遍历每页"}
Loop --> Patch["getBottomRightPatch(page)"]
Patch --> Clean["removeLogoFromImage(patch)"]
Clean --> Composite["applyPatchToImage(original,cleaned,x,y,w,h)"]
Composite --> Loop
Loop --> |完成| Build["createPdfFromImages(finalProcessedPages)"]
Build --> Blob["返回Blob"]
Blob --> Download["下载按钮可用"]
```

图表来源
- [App.tsx](file://App.tsx#L52-L118)
- [services/pdf.ts](file://services/pdf.ts#L10-L59)
- [services/pdf.ts](file://services/pdf.ts#L64-L90)
- [services/pdf.ts](file://services/pdf.ts#L95-L121)
- [services/pdf.ts](file://services/pdf.ts#L123-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)

章节来源
- [App.tsx](file://App.tsx#L52-L118)

## 依赖关系分析
- App.tsx 依赖 services/pdf.ts 与 services/gemini.ts，用于页面提取、补丁处理与 PDF 重建。
- services/pdf.ts 内部依赖 jsPDF 与 PDF.js（通过全局 window.pdfjsLib）。
- services/gemini.ts 依赖 @google/genai SDK，需要有效的 API Key。

```mermaid
graph LR
App["App.tsx"] --> PDFSvc["services/pdf.ts"]
App --> GeminiSvc["services/gemini.ts"]
PDFSvc --> JSPDF["jsPDF"]
PDFSvc --> PDFJS["window.pdfjsLib"]
GeminiSvc --> GenAI["@google/genai"]
```

图表来源
- [App.tsx](file://App.tsx#L1-L120)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)

章节来源
- [App.tsx](file://App.tsx#L1-L120)
- [services/pdf.ts](file://services/pdf.ts#L1-L159)
- [services/gemini.ts](file://services/gemini.ts#L1-L69)

## 性能考量
- 页面渲染与合成均在浏览器端完成，适合中小规模 PDF；大规模 PDF 可能导致内存压力与长时间卡顿。
- 使用高倍数缩放（如 3.5）可显著提升清晰度，但会增加渲染时间与内存占用。
- addImage 的 FAST 压缩模式有助于减小 PDF 体积，但可能牺牲少量质量；可根据需求调整压缩级别。
- 建议：
  - 控制单次处理页数上限，分批处理大文件。
  - 在 UI 层提供进度条与取消机制，改善用户体验。
  - 合理设置重试次数与延迟，避免频繁请求导致超限。

## 故障排查指南
- API Key 无效
  - 现象：抛出特定错误并进入 API_KEY_REQUIRED 状态。
  - 处理：引导用户重新选择有效 API Key。
  - 参考路径
    - [services/gemini.ts](file://services/gemini.ts#L61-L68)
    - [App.tsx](file://App.tsx#L97-L105)
- 无图像数据可重建
  - 现象：createPdfFromImages 抛出“无图像”错误。
  - 处理：检查 finalProcessedPages 是否为空。
  - 参考路径
    - [services/pdf.ts](file://services/pdf.ts#L126-L128)
- PDF.js 加载失败
  - 现象：页面提取阶段无法渲染。
  - 处理：确认 worker 资源地址可达，或改为本地托管。
  - 参考路径
    - [services/pdf.ts](file://services/pdf.ts#L1-L10)
- 合成后覆盖不准确
  - 现象：补丁位置或尺寸不匹配。
  - 处理：核对 getBottomRightPatch 返回的 (x, y, w, h) 与 applyPatchToImage 的参数一致性。
  - 参考路径
    - [services/pdf.ts](file://services/pdf.ts#L64-L90)
    - [services/pdf.ts](file://services/pdf.ts#L95-L121)

章节来源
- [services/gemini.ts](file://services/gemini.ts#L61-L68)
- [App.tsx](file://App.tsx#L97-L105)
- [services/pdf.ts](file://services/pdf.ts#L126-L128)
- [services/pdf.ts](file://services/pdf.ts#L1-L10)
- [services/pdf.ts](file://services/pdf.ts#L64-L90)
- [services/pdf.ts](file://services/pdf.ts#L95-L121)

## 结论
本流程通过“局部补丁清洗 + 精准合成 + 统一比例输出”的设计，在保证文本与排版完整性的同时，高效地移除了 PDF 右下角的水印。createPdfFromImages 以 16:9 横向、像素单位与压缩策略为核心配置，配合 addPage 的首页删除与后续页添加逻辑，确保每一页的尺寸与比例一致；addImage 的 FAST 压缩进一步优化了最终 PDF 的体积。App.tsx 则提供了完整的用户交互与状态反馈，最终将重建后的 PDF 以 Blob 形式提供下载。