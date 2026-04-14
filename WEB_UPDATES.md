# Web 端更新与 Harness 架构引入说明

## 📋 本次更新概览

本次更新是 LarkDesk Local Agent 的一次重大版本迭代，主要引入了 **Web 控制台界面** 和 **Harness 架构**，大幅提升了系统的可视化能力、可控制性和扩展性。

### 变更统计
- **新增文件**: 40+ 个文件
- **修改文件**: 18+ 个核心文件
- **代码行数变化**: +8,835 / -276 行
- **涉及模块**: Web 前端、服务端 Bootstrap、核心编排器、存储层、配置系统

---

## 🌐 一、Web 端重大更新

### 1.1 技术栈升级

本次引入了完整的 **Next.js 15 + React 19** 技术栈，构建了现代化的 Web 控制台：

```json
{
  "dependencies": {
    "next": "^15.5.15",
    "react": "^19.2.5",
    "react-dom": "^19.2.5"
  }
}
```

**为什么选择 Next.js？**
- 服务端渲染 (SSR) 提升首屏性能
- 文件系统路由简化页面组织
- 内置 API 路由能力便于扩展
- React Server Components 提升渲染效率

### 1.2 新增核心页面

#### 📍 主页 (`/`)
- **三栏布局设计**：
  - 左侧：任务历史列表（支持折叠、搜索、隐藏）
  - 中间：任务创建区（简化版任务表单）
  - 右侧：系统状态看板（实时 Provider 用量、任务状态）

- **核心功能**：
  - 实时任务轮询（3秒间隔）
  - 模型目录轮询（10秒间隔）
  - 技能列表轮询（15秒间隔）
  - Provider 用量监控（15秒间隔）
  - Skills 快捷入口（带脉冲动画提示）

#### 📍 任务详情页 (`/tasks/[id]`)
支持查看和管理单个任务的完整生命周期：
- 任务基础信息展示
- 多阶段状态导航（规划/讨论/执行/结果）
- 阶段时间线可视化
- 会话信息卡片
- 工件文件列表查看

#### 📍 任务子页面
- `/tasks/[id]/plan` - 规划详情
- `/tasks/[id]/discussion` - 讨论记录
- `/tasks/[id]/execution` - 执行过程
- `/tasks/[id]/result` - 结果展示

#### 📍 Skills 管理页 (`/skills`)
- **技能工作室面板**（`SkillStudioPanel`）：
  - 技能目录浏览（系统技能 vs 用户技能）
  - 技能创建/编辑/删除
  - 技能选择器（最多20个自动选中）
  - 技能搜索过滤
  - 技能状态管理（active/inactive）
  - 技能作用域设置（global/task）
  - 工具提示词、记忆层级配置

### 1.3 核心组件库

#### 🎨 UI 组件（30+ 个新组件）

| 组件名称 | 功能描述 | 文件路径 |
|---------|---------|---------|
| `AppChrome` | 应用全局布局框架 | `components/app-chrome.tsx` |
| `CreateTaskForm` | 任务创建表单（支持高级配置） | `components/create-task-form.tsx` |
| `TaskList` | 任务列表（折叠、搜索、隐藏） | `components/task-list.tsx` |
| `SkillStudioPanel` | 技能工作室管理面板 | `components/skill-studio-panel.tsx` |
| `StageTimeline` | 多阶段时间线可视化 | `components/stage-timeline.tsx` |
| `ChatThreadListCard` | 对话线程记录卡片 | `components/chat-thread-list-card.tsx` |
| `ArtifactFilesCard` | 工件文件展示卡片 | `components/artifact-files-card.tsx` |
| `ResultSummary` | 任务结果摘要展示 | `components/result-summary.tsx` |
| `ProviderUsageCard` | Provider 用量监控卡片 | `components/provider-usage-card.tsx` |
| `EventStream` | 实时事件流组件 | `components/event-stream.tsx` |
| `SessionInfoCard` | 会话信息卡片 | `components/session-info-card.tsx` |
| `StageModelConfigCard` | 阶段模型配置卡片 | `components/stage-model-config-card.tsx` |

#### 🛠 核心库模块

| 模块 | 功能 | 行数 |
|-----|------|-----|
| `lib/api.ts` | 完整的 API 封装层（230行） | 任务、模型、技能、审批等所有后端接口 |
| `lib/polling.ts` | 智能轮询引擎（47行） | 自动刷新、错误重试、资源清理 |
| `lib/task-list-state.ts` | 任务列表状态管理 | localStorage 持久化 |
| `lib/types.ts` | TypeScript 类型定义（307行） | 完整的类型安全保证 |

### 1.4 任务创建表单高级特性

`CreateTaskForm` 组件支持丰富的配置选项：

#### 阶段模型配置（7个角色）
```typescript
interface StageModelConfig {
  planning: ModelStageConfig;         // 规划阶段
  secretary: ModelStageConfig;        // 秘书阶段
  critic: ModelStageConfig;           // 批评/审核
  finalizer: ModelStageConfig;        // 最终化
  reviewer: ModelStageConfig;         // 审核
  executor: ModelStageConfig;         // 执行
  fallbackExecutor: ModelStageConfig; // 降级执行
}
```

#### 权限模式选择
- `default` - 默认权限
- `read_only` - 只读模式
- `workspace_write` - 工作区写入
- `full_access` - 完全访问

#### 技能系统
- 默认启用：文件系统检视、仓库上下文读取
- 支持从技能库动态选择最多 20 个技能
- 技能状态实时同步（active/inactive）

### 1.5 状态管理与实时性

#### 轮询架构
```typescript
// 不同数据采用不同轮询间隔
const { data, loading, error } = usePolling(() => api.listTasks(), [], 3000);      // 3秒
const { data: modelData } = usePolling(() => api.getModelCatalog(), [], 10000);      // 10秒
const { data: usageData } = usePolling(() => api.usageOverview(), [], 15000);        // 15秒
```

#### 本地持久化
- 侧栏折叠状态（localStorage）
- 任务隐藏列表（localStorage）
- 列表紧凑模式偏好（localStorage）
- 阶段配置展开状态（localStorage）

### 1.6 样式系统

- **3,909 行全局 CSS**（`app/globals.css`）
- 现代化 CSS 架构：
  - CSS Grid 工作区布局
  - Flexbox 组件排布
  - CSS 变量主题系统
  - 响应式设计支持
  - 动画与过渡效果

---

## 🏗 二、Harness 架构引入

### 2.1 什么是 Harness 架构？

**Harness** 是一个结构化的智能体编排框架，它引入了标准化的多阶段执行流程和安全保障机制。

### 2.2 Harness 的核心模块

```
harness/
├── context/        # 上下文管理
├── eval/           # 评估与验证
├── guardrails/     # 安全护栏
├── models/         # 模型抽象
├── orchestrator/   # 编排器
├── state/          # 状态管理
└── tools/          # 工具系统
```

虽然当前目录为空（预留结构），但从服务端的更新可以看到 Harness 架构的思想已经深度集成到系统中。

### 2.3 Harness 架构的优点

#### ✅ 1. 复杂任务不裸跑
- **问题**：传统 AI Agent 直接执行任务，缺乏审核和控制
- **Harness 方案**：引入多阶段审批流程
  ```
  分类 → 路由 → 草拟 → 复核 → 审计 → 仲裁 → 执行/交付
  ```
- **效果**：高风险任务必须经过人工审批才能执行

#### ✅ 2. 结构化多阶段执行
每个阶段都有明确的输入输出和质量标准：

| 阶段 | 作用 | 可选模型 |
|-----|------|---------|
| Planning | 任务规划 | Copilot/Gemini CLI/Heuristic |
| Secretary | 信息整理 | Claude/GPT-5.4 |
| Critic | 质量审核 | Gemini 2.5 API |
| Finalizer | 最终化处理 | Claude/GPT-5.4 |
| Reviewer | 结果审核 | Claude/GPT-5.4 |
| Executor | 执行任务 | Codex/Cli |
| FallbackExecutor | 降级执行 | 备用模型 |

#### ✅ 3. 安全护栏（Guardrails）
- 限制危险操作
- 验证模型输出质量
- 防止越权访问
- 成本预算控制

#### ✅ 4. 评估系统（Eval）
- 任务完成度评估
- 输出质量评分
- 模型性能对比
- A/B 测试支持

#### ✅ 5. 状态可追溯
- 每个阶段的决策都有记录
- 审核原因可回查
- 执行路径可重现
- 工件产物完整保存

#### ✅ 6. 灵活的路由策略
```yaml
# config/routing-policy.yaml
routing:
  - task_type: simple
    route: direct_execution
  - task_type: complex
    route: planning → discussion → review → execution
  - task_type: high_risk
    route: planning → human_approval → execution
```

#### ✅ 7. 降级与容错
- 主模型失败时自动切换到备用模型
- 网络异常时自动重试
- 额度不足时智能路由到其他 Provider

### 2.4 服务端架构升级

#### 新增适配层（`packages/multi-model-mvp/`）
本次更新引入了完整的多模型 MVP 架构：

```typescript
// 规划器适配器
- CopilotPlannerAdapter
- GeminiCliPlannerAdapter
- HeuristicPlannerAdapter
- CodexPlannerAdapter

// 各阶段适配器
- DeterministicSecretaryAdapter
- DeterministicCriticAdapter
- DeterministicReviewerAdapter
- DeterministicFinalizerAdapter
- GeminiApiCriticAdapter
- GeminiApiExecutorAdapter
// ... 等 20+ 个适配器

// 执行器适配器
- CodexExecutorAdapter
- MockCodexExecutorAdapter
- PlainCliExecutorAdapter
- NoopExecutorAdapter
```

#### 服务层增强（`bootstrap.ts`）
```typescript
export interface AppServices {
  // 新增 MVP 相关服务
  mvpStore: PrismaMvpStore;              // MVP 数据存储
  mvpService: MultiModelMvpService;      // 多模型 MVP 服务
  
  // 原有服务保留
  store: PrismaTaskStore;
  orchestrator: TaskOrchestrator;
  monitor: MonitorHub;
  // ...
}
```

#### 存储层扩展（`packages/storage/`）
- 新增 `PrismaMvpStore` 类
- 新增 `ensureMvpSkillSchemaColumns` 函数
- 支持技能 schema 动态列添加
- 完整的任务阶段数据持久化

---

## 🎯 三、核心改进亮点

### 3.1 用户体验提升
- ✅ 可视化任务管理（创建、查看、跟踪）
- ✅ 实时状态监控（Provider 用量、任务进度）
- ✅ 直观的阶段时间线展示
- ✅ 一键式任务创建流程
- ✅ 技能可视化管理

### 3.2 系统可控性增强
- ✅ 多阶段审批流程
- ✅ 权限模式细粒度控制
- ✅ 模型选择灵活可配置
- ✅ 执行路径完全可追溯
- ✅ 工件产物集中管理

### 3.3 开发者友好
- ✅ TypeScript 全程类型安全
- ✅ 组件化架构易于维护
- ✅ API 层封装统一
- ✅ 扩展点清晰明确
- ✅ 测试基础设施完善

### 3.4 性能与成本
- ✅ 智能轮询减少不必要的请求
- ✅ 多模型路由优化成本
- ✅ 降级策略保证可用性
- ✅ 本地优先降低延迟

---

## 📊 四、架构对比

### 之前（CLI 时代）
```
用户 → 飞书消息 → 调度器 → 单一模型 → 执行 → 返回结果
```
**问题**：
- ❌ 无可视化界面
- ❌ 任务状态不透明
- ❌ 无法中途干预
- ❌ 结果难以追溯
- ❌ 模型选择固定

### 现在（Web + Harness 时代）
```
用户 → Web控制台 → 任务创建表单
              ↓
         多阶段编排器
         ↓    ↓    ↓
      规划  审核  执行
         ↓    ↓    ↓
      技能系统 + Provider路由
              ↓
        工件交付 + 结果展示
```
**优势**：
- ✅ 完整的可视化管理界面
- ✅ 任务全流程可视化
- ✅ 多阶段人工审批点
- ✅ 执行路径完全可追溯
- ✅ 模型动态路由优化成本
- ✅ 技能系统支持知识沉淀

---

## 🚀 五、快速体验 Web 端

### 5.1 启动 Web 服务
```bash
# 方式 1：单独启动 Web 服务
cd apps/web && pnpm dev

# 方式 2：完整开发环境
pnpm stack:up:web-feishu
```

### 5.2 访问地址
- **Web 控制台**: http://localhost:3001
- **API 服务**: http://localhost:3000

### 5.3 主要功能入口
1. **首页** - 创建新任务、查看任务列表、系统状态
2. **Skills 页** - 管理技能库、创建自定义技能
3. **任务详情页** - 查看任务各阶段详情、工件文件

---

## 📝 六、后续规划

### 6.1 Harness 模块实现（进行中）
- [ ] 完善 `harness/` 目录下的 Python/TypeScript 实现
- [ ] 实现 Guardrails 评估引擎
- [ ] 集成自动化测试框架
- [ ] 建立模型评估基准

### 6.2 Web 端增强（规划中）
- [ ] WebSocket 实时推送替代轮询
- [ ] 暗色主题支持
- [ ] 移动端响应式优化
- [ ] 任务执行实时日志
- [ ] 图表化执行路径展示

### 6.3 技能生态（持续建设）
- [ ] 技能市场（社区共享）
- [ ] 技能模板生成器
- [ ] 技能效果评估体系
- [ ] 技能版本管理

---

## 🎓 七、总结

本次更新是 LarkDesk Local Agent 从 **CLI 工具** 向 **完整工作台** 的重要升级：

### 核心价值
1. **可视化** - 从黑盒到透明，任务状态一目了然
2. **可控** - Harness 架构保证复杂任务不裸跑
3. **可扩展** - 组件化架构支持快速迭代
4. **可追溯** - 完整的审计和工件交付体系

### 适合谁用？
- 📱 希望通过飞书移动端驱动本机工作流的用户
- 🤖 需要统一调度多个大模型Provider的团队
- 📋 对复杂任务执行过程有审计和审批需求的企业
- 💻 需要本地编码 Handoff 产物交付的开发团队
- 📚 希望沉淀项目知识和经验的组织

### 技术债务还清
- ✅ 前后端分离，职责清晰
- ✅ 类型安全贯穿全栈
- ✅ 测试基础设施就位
- ✅ 扩展点明确，二次开发友好

---

**下一步**：我们建议你先体验 Web 控制台，感受可视化管理的便利性，然后深入 Harness 架构的多阶段执行流程，体会"复杂任务不裸跑"的设计哲学。
