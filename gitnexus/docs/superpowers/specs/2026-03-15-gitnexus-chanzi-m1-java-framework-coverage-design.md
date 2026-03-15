---
title: "GitNexus ↔ Chanzi 对齐：M1 Java 框架覆盖（离线建图）设计"
date: 2026-03-15
scope: M1
status: draft
---

## 目标（M1）

在 **不编译** 的前提下，将 Chanzi 的“Java 多框架入口/绑定/配置”信息**建模进统一图（Kuzu）**，并能在 **gitnexus-web dataflow window** 里通过 **k-hop neighborhood**（`DATAFLOW_*` + `BIND_*`）跨到这些框架/配置节点。

覆盖范围（用户要求的 Chanzi Java 生态）：
- Servlet & Filter
- Spring MVC / Spring Boot
- Dubbo
- Thrift
- JFinal / JBoot / solon
- Netty
- Struts2
- JAX-WS（含 CXF）
- JAX-RS（含 Jersey / Dropwizard）
- MyBatis（XML + 注解）
- JDK HttpServer
- JSP
- JSF
- motan
- XML / YAML / Properties / Maven POM / Gradle

## 非目标（M1 不做）

- 污点分析引擎（source/sink/sanitizer 规则、传播、source→sink 路径、漏洞产出）——归入 M3。
- chanzimyedit 中“调用点/CallArg 细粒度属性与建模”（selectors/receiverTypes/returnTypes/argPosition/receivers 等）——归入 M2。

> 说明：MyBatis `${}`/`#{}` → method arg、DubboServiceArg 属于 wiring 的“细粒度参数级绑定”。若必须在 M1 就做到参数级绑定，将与 M2 的 CallArg 建模强耦合；推荐 M1 先做到 method 级绑定 + 证据节点可追溯，M2 再升级到 arg 级绑定与属性对齐。

## 现状盘点（GitNexus 已有）

- 统一关系表：`CodeRelation(type, confidence, reason, step)`（Kuzu hybrid schema）。
- DFG 边族：`DEFUSE/LOAD/STORE/CALL/CALLIMPL` + `LAMBDA_PARAM/LAMBDA_CAPTURE`。
- Wiring（已实现）：web.xml、struts.xml、dubbo/motan XML、mybatis XML、YAML、Properties、POM、Gradle。
- Dataflow neighborhood：`GET /api/dataflow/neighborhood`（bounded BFS，默认 edgeTypes 覆盖 DFG + BIND_*）。

## 设计原则

1) **召回优先、证据可追溯**：宁可多建 CodeElement 节点与低置信度边，也不漏掉框架入口/绑定线索。
2) **统一图模型**：所有框架输出都落为：
   - `CodeElement` 节点（表示 route/service/config/statement 等“框架实体”）
   - `BIND_*` 关系（File → CodeElement；CodeElement → Class/Method；必要时 File → Class/Method）
   - `confidence + reason` 记录证据来源（xml/annotation/heuristic 等）。
3) **不引入新依赖**：优先复用 tree-sitter 与现有 pipeline 读文件机制；对 IDL/JSP/JSF 先用轻量解析/regex。

## 图建模（M1）

### 节点

- `File`：现有。
- `Class` / `Method`：现有（由 parsing/structure 产出）。
- `CodeElement`：新增/复用，承载：
  - `name`：如 `spring:route:GET:/users/{id}`、`jaxrs:route:GET:/v1/ping`、`jaxws:service:com.foo.HelloService`、`httpserver:context:/health`、`netty:handler:com.foo.MyHandler`、`thrift:service:UserService.getUser`、`jsp:/WEB-INF/a.jsp`、`jsf:managed-bean:fooBean`、`mybatis:statement:com.foo.Mapper.selectById`。
  - `filePath/startLine/endLine/description/tags`：用于 UI 定位与证据解释。

### 边（关系类型）

- 延续 `BIND_*` 族：
  - 已有：`BIND_WEBXML/BIND_STRUTS_XML/BIND_DUBBO_XML/BIND_MOTAN_XML/BIND_MYBATIS_XML/BIND_MYBATIS_ANNOTATION/BIND_YAML/BIND_PROPERTIES/BIND_POM/BIND_GRADLE`
  - M1 新增（需要扩展 `GraphRelationship['type']` + Kuzu schema + API 默认 edgeTypes）：
    - `BIND_SPRING_ANNOTATION`
    - `BIND_JAXRS_ANNOTATION`
    - `BIND_JAXWS_ANNOTATION`
    - `BIND_CXF_XML`（如 cxf-servlet.xml / web.xml wiring 也可复用 BIND_WEBXML）
    - `BIND_JDK_HTTPSERVER`
    - `BIND_NETTY`
    - `BIND_THRIFT_IDL`
    - `BIND_JSP`
    - `BIND_JSF`
    - `BIND_JFINAL` / `BIND_JBOOT` / `BIND_SOLON`

> 注：若希望减少关系类型爆炸，可将以上合并为 `BIND_JAVA_FRAMEWORK`，并用 `reason/tags` 区分；但这会降低按框架筛选与验收的可观测性。本设计优先“可验收”。

## 抽取策略（每框架两层证据）

### A. Config/Wiring 层（文件驱动）

- web.xml：已支持 servlet/filter class。
- Struts2：已支持 struts.xml class。
- Dubbo/Motan：已支持 XML interface。
- MyBatis XML：已支持 namespace + statementId。
- YAML/Properties/POM/Gradle：已支持。

新增：
- Thrift：扫描 `*.thrift`，抽取 `service`/`rpc`，建 `thrift:*` CodeElement + `BIND_THRIFT_IDL`。
- JSP：扫描 `*.jsp/*.jspx`，建 `jsp:*` CodeElement + `BIND_JSP`。
- JSF：扫描 `faces-config.xml` + `*.xhtml`（先做 faces-config 里的 managed-bean/navigation），建 `jsf:*` CodeElement + `BIND_JSF`。
- CXF：扫描常见 `cxf-servlet.xml`/`*cxf*.xml`（先做 endpoint/bean id 线索），建 `cxf:*` CodeElement + `BIND_CXF_XML`。

### B. Java/Annotation 层（代码驱动）

在 `.java` 文件中抽取：
- Spring MVC：`@RestController/@Controller` + `@RequestMapping/@GetMapping/@PostMapping/@PutMapping/@DeleteMapping` → route CodeElement，绑定到对应 Method/Class。
- JAX-RS：`@Path` + `@GET/@POST/...` → route CodeElement，绑定到 Method/Class。
- JAX-WS：`@WebService/@WebMethod` → service/operation CodeElement，绑定到 Class/Method。
- JDK HttpServer：`HttpServer.create(...); server.createContext("/path", handler)` → context CodeElement，绑定到 handler（类/方法/匿名类）与文件。
- Netty：`ChannelInitializer.initChannel` + `pipeline.addLast(...)`/`@ChannelHandler.Sharable` → handler chain CodeElement，绑定到 handler class。
- JFinal/JBoot/solon：覆盖常见路由注册/注解模式（以召回为主，逐步补齐模式库）。
- MyBatis 注解：`@Select/@Insert/@Update/@Delete`（含 Provider 变体）→ statement CodeElement，绑定到 Mapper Method（并在 M2 做 arg 级映射）。

## Pipeline 集成点

- 在 `runPipelineFromRepo` 的 wiring/dataflow 阶段：
  - 扩展 wiringPaths：加入 `.thrift/.jsp/.jspx/.xhtml/faces-config.xml/*cxf*.xml`。
  - 新增 `processJavaFrameworkBindings(graph, javaFiles)`：只读 javaFiles 内容，产出 CodeElement + BIND_*。
  - 新增/扩展 `processWiring`：处理 Thrift/JSP/JSF/CXF 文件。

## 验收与测试（M1）

每个框架提供一个最小 fixture repo 的 integration test：
- 构造对应配置/注解/调用模式
- 跑 `runPipelineFromRepo`
- 断言 Kuzu 中存在对应 `BIND_*` 边与 `CodeElement` 节点（并可从 Java Method 节点通过 k-hop neighborhood 看到）。

## 风险与缓解

- 关系类型爆炸：通过“可选合并”为单一 `BIND_JAVA_FRAMEWORK` 兜底。
- 无编译导致解析不全：用 `confidence` 分层 + `reason` 解释；允许 ambiguous 多边。
- 与 M2/M3 的耦合：M1 只保证“入口/绑定可见”，不保证“参数级精确流”。
