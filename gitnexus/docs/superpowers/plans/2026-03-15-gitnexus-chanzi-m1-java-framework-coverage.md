# M1 Java 框架覆盖（离线建图）Implementation Plan

> **For agentic workers:** REQUIRED: Use `superpowers:subagent-driven-development` (if available) or `superpowers:executing-plans` to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不编译的前提下，把 Chanzi 要求的 Java 多框架入口/绑定/配置线索抽取进 GitNexus 统一图（Kuzu），并确保 dataflow window 的 `/api/dataflow/neighborhood` 默认能跨到这些 `BIND_*`。

**Architecture:** 以“Config/Wiring（文件驱动）+ Java/Annotation（代码驱动）”双层证据抽取为主；输出统一为 `CodeElement` 节点 + `CodeRelation(type=BIND_*)` 边，并用 `confidence/reason/tags` 表达证据来源与可追溯性。

**Tech Stack:** Node.js (TypeScript), tree-sitter（已有但 M1 优先轻量 regex/逐行扫描）, KuzuDB（hybrid schema）, Vitest。

**Spec:** `docs/superpowers/specs/2026-03-15-gitnexus-chanzi-m1-java-framework-coverage-design.md`

---

## 0) 预检（必须做，避免破坏面扩大）

> GitNexus 规范要求：**改任何函数/类/方法前必须跑 impact**；提交前必须 `gitnexus_detect_changes()`（MCP 工具）。

- [ ] **Step 0.1: 确认当前分支与工作区干净度（仅信息）**

Run:
```bash
git status
git diff --stat
```

- [ ] **Step 0.2: 确认 GitNexus index 未过期（若提示 stale 先 analyze）**

Run:
```bash
npx gitnexus status
```

If stale, run:
```bash
npx gitnexus analyze
```

- [ ] **Step 0.3: 识别将要修改的关键 symbol，逐个跑 impact（实现时执行）**

实现中会改到这些模块（至少）：
- `runPipelineFromRepo`（`src/core/ingestion/pipeline.ts`）
- `processWiring`（`src/core/ingestion/wiring/wiring-processor.ts`）
- API 默认 edgeTypes（`src/server/api.ts`）
- 关系类型白名单（`src/core/kuzu/schema.ts`, `src/core/graph/types.ts`）

Impact（CLI 兜底，MCP 更佳）：
```bash
node dist/cli/index.js impact runPipelineFromRepo --include-tests
node dist/cli/index.js impact processWiring --include-tests
node dist/cli/index.js impact createServer --include-tests
```

---

## 1) 关系类型扩展：为新框架预留 `BIND_*`（最小可用集合）

**Files:**
- Modify: `src/core/graph/types.ts`（扩展 `GraphRelationship['type']` union）
- Modify: `src/core/kuzu/schema.ts`（扩展 `REL_TYPES` 白名单）
- Modify: `src/server/api.ts`（`defaultEdgeTypes` 增补）

- [ ] **Step 1.1: 写一个会失败的 integration test（先断言类型存在）**

Create: `test/integration/java-framework-wiring-pipeline.test.ts`

最小断言：当 repo 里出现 Spring controller 注解时，graph.relationships 里应出现 `BIND_SPRING_ANNOTATION`。

示例（测试先写，预期先 FAIL）：
```ts
import { describe, it, expect } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import { runPipelineFromRepo } from '../../src/core/ingestion/pipeline.js';

describe('java framework wiring integration', () => {
  it('emits Spring wiring edges', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-jfw-${Date.now()}`);
    const write = async (rel: string, content: string) => {
      const abs = path.join(tmpDir, rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf-8');
      return rel.replace(/\\/g, '/');
    };
    await write('src/main/java/com/example/C.java', [
      'package com.example;',
      'import org.springframework.web.bind.annotation.*;',
      '@RestController',
      'public class C {',
      '  @GetMapping("/ping")',
      '  public String ping() { return "ok"; }',
      '}',
      '',
    ].join('\n'));

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});
      const types = new Set(result.graph.relationships.map(r => r.type));
      expect(types.has('BIND_SPRING_ANNOTATION')).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);
});
```

- [ ] **Step 1.2: 跑该测试，确认 FAIL（因为还没实现/没在 types/schema 里声明）**

Run:
```bash
npm run test:integration -- --run test/integration/java-framework-wiring-pipeline.test.ts
```

- [ ] **Step 1.3: 在 `types.ts` 与 `schema.ts` 中加入 M1 关系类型集合**

建议 M1 新增（按设计文档，可后续再补/合并）：
- `BIND_SPRING_ANNOTATION`
- `BIND_JAXRS_ANNOTATION`
- `BIND_JAXWS_ANNOTATION`
- `BIND_JDK_HTTPSERVER`
- `BIND_NETTY`
- `BIND_THRIFT_IDL`
- `BIND_JSP`
- `BIND_JSF`
- `BIND_JFINAL`
- `BIND_JBOOT`
- `BIND_SOLON`
- `BIND_CXF_XML`

实现注意：
- `src/core/graph/types.ts` 的 union 需要与 `src/core/kuzu/schema.ts` 的 `REL_TYPES` 同步。

- [ ] **Step 1.4: 更新 `/api/dataflow/neighborhood` 默认 edgeTypes**

Modify: `src/server/api.ts` 的 `defaultEdgeTypes`，把上面的 `BIND_*` 追加进去。

- [ ] **Step 1.5: 重新跑测试，确认 Step 1.1 的测试仍 FAIL（因为 extractor 还没写）**

Run:
```bash
npm run test:integration -- --run test/integration/java-framework-wiring-pipeline.test.ts
```

---

## 2) Config/Wiring 扩展：补齐 Thrift/JSP/JSF/CXF 文件扫描与节点

**Files:**
- Modify: `src/core/ingestion/pipeline.ts`（wiringPaths 扫描扩展）
- Modify: `src/core/ingestion/wiring/wiring-processor.ts`（新增解析分支 + `WiringEdgeType` 扩展）
- Test: `test/integration/java-framework-wiring-pipeline.test.ts`（新增子用例）

- [ ] **Step 2.1: 在测试里加入 4 类文件并断言 BIND_* 关系出现（先 FAIL）**

在同一个 tmp repo 里再写入：
- `api.thrift`（含 `service` 与 `rpc`）→ 期望 `BIND_THRIFT_IDL`
- `src/main/webapp/a.jsp` → 期望 `BIND_JSP`
- `faces-config.xml` + `src/main/webapp/a.xhtml` → 期望 `BIND_JSF`
- `cxf-servlet.xml`（或 `config/cxf.xml`）→ 期望 `BIND_CXF_XML`

- [ ] **Step 2.2: 跑测试，确认 FAIL**

Run:
```bash
npm run test:integration -- --run test/integration/java-framework-wiring-pipeline.test.ts
```

- [ ] **Step 2.3: 扩展 `pipeline.ts` 的 wiringPaths**

在 `runPipelineFromRepo` 的 wiringPaths filter 中加入：
- `.thrift`
- `.jsp` / `.jspx`
- `.xhtml`
- `faces-config.xml`
- `cxf-servlet.xml` 与/或 `*cxf*.xml`

- [ ] **Step 2.4: 在 `wiring-processor.ts` 增加解析逻辑（最小可用 regex 版）**

实现建议：
- Thrift：逐行扫描：
  - `service\s+(\w+)\s*\{`
  - `\b(\w+)\s+(\w+)\s*\(`（返回类型+方法名，忽略注释/空行）
  - 生成 `CodeElement`：`thrift:service:<S>` 与 `thrift:rpc:<S>.<m>`
  - `File(thrift)` → `CodeElement` 用 `BIND_THRIFT_IDL`
- JSP：每个 `.jsp/.jspx` 至少生成一个 `CodeElement`：`jsp:<filePath>`，`File` → `CodeElement` 用 `BIND_JSP`
- JSF：
  - `faces-config.xml`：抽取 `<managed-bean-name>` 与 `<managed-bean-class>`（轻量 regex）生成 `jsf:managed-bean:*`。
  - `.xhtml`：生成 `jsf:xhtml:<filePath>`（先不做 EL 绑定，后续 M2/M3 再加）。
  - `File` → `CodeElement` 用 `BIND_JSF`
- CXF：先做“XML 属性 FQN 抽取”复用 `parseXmlAttrFqns(content, 'class'|'serviceClass'|'implementor')`，生成 `cxf:class:<fqn>` CodeElement，`File` → `CodeElement` 用 `BIND_CXF_XML`。

- [ ] **Step 2.5: 跑测试，确认这 4 类文件的 BIND_* 断言通过**

Run:
```bash
npm run test:integration -- --run test/integration/java-framework-wiring-pipeline.test.ts
```

---

## 3) Java/Annotation Wiring：MyBatis 注解（对齐 Chanzi I1lIl1Il1I.java 的核心行为）

> Chanzi 行为要点：识别 `@Select/@Insert/@Update/@Delete`，并从 SQL 字符串里抽取 `#{}`（safe）与 `${}`（unsafe）占位符，形成可追溯节点。

**Files:**
- Create: `src/core/ingestion/wiring/java-framework-wiring.ts`
- Modify: `src/core/ingestion/pipeline.ts`（复用 javaFiles 内容调用该处理器）
- Test: `test/integration/java-framework-wiring-pipeline.test.ts`

- [ ] **Step 3.1: 先写失败测试：MyBatis 注解应产出 `BIND_MYBATIS_ANNOTATION`**

在测试 repo 增加：
```java
package com.example;
import org.apache.ibatis.annotations.*;
public interface UserMapper {
  @Select("select * from user where id = #{id} and name = ${name}")
  String find(@Param("id") String id, @Param("name") String name);
}
```

断言：
- relationships type 包含 `BIND_MYBATIS_ANNOTATION`
- nodes 里存在 tags 含 `MybatisAnnotationSafeArg` 与 `MybatisAnnotationUnsafeArg` 的 CodeElement

- [ ] **Step 3.2: 跑测试确认 FAIL**

- [ ] **Step 3.3: 实现 `processJavaFrameworkWiring(graph, javaFiles)`（MyBatis 部分）**

最小实现策略（不引入依赖，逐行扫描）：
- 识别注解行：`@Select\(|@Insert\(|@Update\(|@Delete\(`
- 收集注解参数中的字符串（允许多行拼接先做简化：只处理同一行或连续引号行）
- 用 Chanzi 同款占位符 regex：`/(?:#|\$)\{([^}]+)\}/g`
  - `#{x}` → 生成 CodeElement（tags 含 `MybatisAnnotationSafeArg`）
  - `${x}` → 生成 CodeElement（tags 含 `MybatisAnnotationUnsafeArg`）
- 生成 `BIND_MYBATIS_ANNOTATION`：
  - `File(java)` → `CodeElement(placeholder)`
  - （可选）`Method`（generateId('Method', `${filePath}:${methodName}`)）→ placeholder（同样 BIND_MYBATIS_ANNOTATION，confidence 更低）

- [ ] **Step 3.4: 跑测试确认 PASS**

---

## 4) Java/Annotation Wiring：Spring MVC/Boot（对齐 SpringControllerArg 思路）

**Files:**
- Modify: `src/core/ingestion/wiring/java-framework-wiring.ts`
- Test: `test/integration/java-framework-wiring-pipeline.test.ts`

- [ ] **Step 4.1: 写失败测试：Spring controller 方法应产出 `BIND_SPRING_ANNOTATION`**

覆盖至少：
- `@RestController`/`@Controller`
- `@GetMapping("/x")`
- `@RequestMapping(value="/x", method=RequestMethod.POST)`

断言：
- `BIND_SPRING_ANNOTATION` 存在
- `CodeElement` name 形如 `spring:route:GET:/x`
- 并尝试绑定到 `Method` 节点（`sourceId` or `targetId` 等于 `generateId('Method', `${filePath}:m`)`）

- [ ] **Step 4.2: 实现 Spring 扫描**

逐行状态机：
- 记录 class-level prefix：`@RequestMapping("/api")`
- 收集 method-level mapping 注解后，解析 httpMethod + path，拼接 class prefix
- 生成 route CodeElement（tags 建议含：`wiring`,`spring`,`SpringControllerArg`）
- 建边：
  - `File(java)` → route（BIND_SPRING_ANNOTATION）
  - route → `Method`（BIND_SPRING_ANNOTATION，confidence 0.6-0.8）

- [ ] **Step 4.3: 跑测试确认 PASS**

---

## 5) Java/Annotation Wiring：JAX-RS / JAX-WS / JDK HttpServer

### 5A) JAX-RS

**Test first:**
- [ ] 新增 Java 文件：`@Path` + `@GET/@POST` + method-level `@Path`
- [ ] 断言 `BIND_JAXRS_ANNOTATION` + `CodeElement` `jaxrs:route:GET:/...`

**Implementation:**
- [ ] 在 `java-framework-wiring.ts` 中加入 `@Path`/HTTP method 注解解析与拼接规则（class-level + method-level）。

### 5B) JAX-WS

**Test first:**
- [ ] `@WebService` + `@WebMethod` 断言 `BIND_JAXWS_ANNOTATION` 与 `jaxws:*` CodeElement。

**Implementation:**
- [ ] 识别 `@WebService`（class/interface）→ service CodeElement
- [ ] 识别 `@WebMethod`（method）→ operation CodeElement

### 5C) JDK HttpServer

**Test first:**
- [ ] 写 `handle(HttpExchange exchange)` + `createContext("/health", new H())` 断言 `BIND_JDK_HTTPSERVER`。

**Implementation:**
- [ ] 识别 `handle\s*\(\s*HttpExchange\s+\w+` 生成 handler CodeElement（tags 含 `HttpHandlerArg`）
- [ ] 识别 `createContext\(\s*"([^"]+)"` 生成 context CodeElement
- [ ] 尝试从第二参数 `new (\w+)\(` 或 `this::(\w+)` 建立 context→handler/Method 绑定（低置信度可接受）。

---

## 6) Java/Annotation Wiring：Netty / Thrift handler / JSP service / JSF xhtml（先做最小可追溯）

### 6A) Netty

**Test first:**
- [ ] `ChannelInitializer` + `pipeline.addLast(new H())` 断言 `BIND_NETTY` 与 `netty:*` CodeElement。

**Implementation:**
- [ ] 识别 extends/implements Netty 关键类型（粗略：import 包含 `io.netty.`；类名/父类含 `ChannelInitializer|ChannelHandler`）
- [ ] 识别 `addLast(` 行提取 `new (\w+)\(` 作为 handler 名

### 6B) Thrift（handler）

M1 仅做 `.thrift`（Task 2 已覆盖 `BIND_THRIFT_IDL`）。
若要做 `ThriftHandlerArg`（Java handler 参数）建议放到 M2（需要更强的 callsite/arg 绑定）。

### 6C) JSP/JSF

M1 仅做文件级 CodeElement（Task 2 已覆盖）。

---

## 7) Java/框架识别：JFinal / JBoot / solon

**Test first:**
- [ ] JFinal：import `com.jfinal.core.Controller` + `extends Controller` → `BIND_JFINAL`
- [ ] JBoot：import `io.jboot.web.controller.JbootController` 或 `io.jboot.web.controller.annotation.RequestMapping` → `BIND_JBOOT`
- [ ] solon：import `org.noear.solon.annotation.*` + `@Mapping`/`@Controller` → `BIND_SOLON`

**Implementation:**
- [ ] 逐行扫描 import 与 class 声明，产出对应 controller CodeElement（tags 分别含 `JfinalControllerArg` / `JbootControllerArg` / `SolonControllerArg`），并尝试绑定到 `Class` 节点。

---

## 8) 回归与证明（M1 完整回归）

- [ ] **Step 8.1: TypeScript build**

Run:
```bash
npm run build
```

- [ ] **Step 8.2: Unit tests（threads pool）**

Run:
```bash
npm run test
```

- [ ] **Step 8.3: Integration tests（forks pool）**

Run:
```bash
npm run test:integration
```

- [ ] **Step 8.4:（可选）启动服务 + web UI 手动 spot-check**

Run:
```bash
npx gitnexus serve --port 5177
```
然后在 UI 选中一个 framework CodeElement / Java Method，确认 dataflow window 的 k-hop 能跨到 `BIND_*` 相关节点。

- [ ] **Step 8.5:（提交前）gitnexus_detect_changes**

按 CLAUDE/AGENTS 规范：提交前跑 `gitnexus_detect_changes({scope:"staged"})`（MCP 工具）。

> 注意：本 plan 不包含自动 commit 步骤（系统约束：未收到你的明确指令前不能 commit）。如你希望我提交，请你明确说“请提交”，我再按仓库 commit 规范拆分多提交。
