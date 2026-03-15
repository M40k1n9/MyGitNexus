import { describe, it, expect } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';

import { runPipelineFromRepo } from '../../src/core/ingestion/pipeline.js';

describe('pipeline java framework wiring integration', () => {
  it('emits Spring wiring edges from annotations', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-jfw-${Date.now()}`);

    const write = async (rel: string, content: string) => {
      const abs = path.join(tmpDir, rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf-8');
      return rel.replace(/\\/g, '/');
    };

    await write(
      'src/main/java/com/example/C.java',
      [
        'package com.example;',
        'import org.springframework.web.bind.annotation.*;',
        '@RestController',
        'public class C {',
        '  @GetMapping("/ping")',
        '  public String ping() { return "ok"; }',
        '}',
        '',
      ].join('\n'),
    );

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});
      const relTypes = new Set(result.graph.relationships.map(r => r.type));
      expect(relTypes.has('BIND_SPRING_ANNOTATION')).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);

  it('emits wiring edges for Thrift/JSP/JSF/CXF files', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-jfw-files-${Date.now()}`);

    const write = async (rel: string, content: string) => {
      const abs = path.join(tmpDir, rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf-8');
      return rel.replace(/\\/g, '/');
    };

    await write(
      'api.thrift',
      [
        'service UserService {',
        '  string getUser(1: string id)',
        '}',
        '',
      ].join('\n'),
    );

    await write('src/main/webapp/a.jsp', '<%-- demo --%>\n');

    await write(
      'faces-config.xml',
      [
        '<faces-config>',
        '  <managed-bean>',
        '    <managed-bean-name>userBean</managed-bean-name>',
        '    <managed-bean-class>com.example.UserBean</managed-bean-class>',
        '  </managed-bean>',
        '</faces-config>',
        '',
      ].join('\n'),
    );

    await write('src/main/webapp/a.xhtml', '<html xmlns=\"http://www.w3.org/1999/xhtml\"></html>\n');

    await write(
      'config/cxf-servlet.xml',
      [
        '<beans>',
        '  <jaxws:endpoint id="hello" implementor="com.example.HelloServiceImpl" address="/hello" />',
        '</beans>',
        '',
      ].join('\n'),
    );

    await write('src/main/java/com/example/HelloServiceImpl.java', 'package com.example; public class HelloServiceImpl {}\n');

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});
      const relTypes = new Set(result.graph.relationships.map(r => r.type));

      expect(relTypes.has('BIND_THRIFT_IDL')).toBe(true);
      expect(relTypes.has('BIND_JSP')).toBe(true);
      expect(relTypes.has('BIND_JSF')).toBe(true);
      expect(relTypes.has('BIND_CXF_XML')).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);

  it('emits MyBatis annotation wiring edges and placeholder tags', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-jfw-myb-anno-${Date.now()}`);

    const write = async (rel: string, content: string) => {
      const abs = path.join(tmpDir, rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf-8');
      return rel.replace(/\\/g, '/');
    };

    await write(
      'src/main/java/com/example/UserMapper.java',
      [
        'package com.example;',
        'import org.apache.ibatis.annotations.*;',
        'public interface UserMapper {',
        '  @Select("select * from user where id = #{id} and name = ${name}")',
        '  String find(@Param("id") String id, @Param("name") String name);',
        '}',
        '',
      ].join('\n'),
    );

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});
      const relTypes = new Set(result.graph.relationships.map(r => r.type));
      expect(relTypes.has('BIND_MYBATIS_ANNOTATION')).toBe(true);

      const tagSets = result.graph.nodes
        .filter(n => n.label === 'CodeElement')
        .map(n => new Set((n.properties as any).tags ?? []));

      expect(tagSets.some(s => s.has('MybatisAnnotationSafeArg'))).toBe(true);
      expect(tagSets.some(s => s.has('MybatisAnnotationUnsafeArg'))).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);

  it('emits JAX-RS wiring edges from annotations', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-jfw-jaxrs-${Date.now()}`);

    const write = async (rel: string, content: string) => {
      const abs = path.join(tmpDir, rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf-8');
      return rel.replace(/\\/g, '/');
    };

    await write(
      'src/main/java/com/example/R.java',
      [
        'package com.example;',
        'import jakarta.ws.rs.*;',
        '@Path("/api")',
        'public class R {',
        '  @GET',
        '  @Path("/ping")',
        '  public String ping() { return "ok"; }',
        '}',
        '',
      ].join('\n'),
    );

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});
      const relTypes = new Set(result.graph.relationships.map(r => r.type));
      expect(relTypes.has('BIND_JAXRS_ANNOTATION')).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);

  it('emits JAX-WS wiring edges from annotations', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-jfw-jaxws-${Date.now()}`);

    const write = async (rel: string, content: string) => {
      const abs = path.join(tmpDir, rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf-8');
      return rel.replace(/\\/g, '/');
    };

    await write(
      'src/main/java/com/example/S.java',
      [
        'package com.example;',
        'import jakarta.jws.*;',
        '@WebService',
        'public class S {',
        '  @WebMethod',
        '  public String hi(String x) { return x; }',
        '}',
        '',
      ].join('\n'),
    );

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});
      const relTypes = new Set(result.graph.relationships.map(r => r.type));
      expect(relTypes.has('BIND_JAXWS_ANNOTATION')).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);

  it('emits JDK HttpServer wiring edges from createContext', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-jfw-httpserver-${Date.now()}`);

    const write = async (rel: string, content: string) => {
      const abs = path.join(tmpDir, rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf-8');
      return rel.replace(/\\/g, '/');
    };

    await write(
      'src/main/java/com/example/H.java',
      [
        'package com.example;',
        'import com.sun.net.httpserver.*;',
        'public class H implements HttpHandler {',
        '  public void handle(HttpExchange exchange) { }',
        '}',
        '',
      ].join('\n'),
    );

    await write(
      'src/main/java/com/example/Main.java',
      [
        'package com.example;',
        'import com.sun.net.httpserver.*;',
        'import java.net.InetSocketAddress;',
        'public class Main {',
        '  public static void main(String[] args) throws Exception {',
        '    HttpServer s = HttpServer.create(new InetSocketAddress(0), 0);',
        '    s.createContext("/health", new H());',
        '  }',
        '}',
        '',
      ].join('\n'),
    );

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});
      const relTypes = new Set(result.graph.relationships.map(r => r.type));
      expect(relTypes.has('BIND_JDK_HTTPSERVER')).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);

  it('emits Netty/JFinal/JBoot/solon wiring edges from code patterns', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-jfw-misc-${Date.now()}`);

    const write = async (rel: string, content: string) => {
      const abs = path.join(tmpDir, rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf-8');
      return rel.replace(/\\/g, '/');
    };

    await write(
      'src/main/java/com/example/MyHandler.java',
      [
        'package com.example;',
        'import io.netty.channel.*;',
        'public class MyHandler extends ChannelInboundHandlerAdapter {}',
        '',
      ].join('\n'),
    );
    await write(
      'src/main/java/com/example/NettyInit.java',
      [
        'package com.example;',
        'import io.netty.channel.*;',
        'public class NettyInit {',
        '  void init(ChannelPipeline p) {',
        '    p.addLast(new MyHandler());',
        '  }',
        '}',
        '',
      ].join('\n'),
    );

    await write(
      'src/main/java/com/example/JF.java',
      [
        'package com.example;',
        'import com.jfinal.core.Controller;',
        'public class JF extends Controller {}',
        '',
      ].join('\n'),
    );

    await write(
      'src/main/java/com/example/JB.java',
      [
        'package com.example;',
        'import io.jboot.web.controller.JbootController;',
        'public class JB extends JbootController {}',
        '',
      ].join('\n'),
    );

    await write(
      'src/main/java/com/example/SL.java',
      [
        'package com.example;',
        'import org.noear.solon.annotation.*;',
        '@Controller',
        'public class SL {',
        '  @Mapping("/x")',
        '  public String x() { return "ok"; }',
        '}',
        '',
      ].join('\n'),
    );

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});
      const relTypes = new Set(result.graph.relationships.map(r => r.type));
      expect(relTypes.has('BIND_NETTY')).toBe(true);
      expect(relTypes.has('BIND_JFINAL')).toBe(true);
      expect(relTypes.has('BIND_JBOOT')).toBe(true);
      expect(relTypes.has('BIND_SOLON')).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);
});
