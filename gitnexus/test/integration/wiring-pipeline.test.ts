import { describe, it, expect } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';

import { runPipelineFromRepo } from '../../src/core/ingestion/pipeline.js';

describe('pipeline wiring integration', () => {
  it('emits BIND_* wiring edges for common config/build files', async () => {
    const tmpDir = path.join(os.tmpdir(), `gn-wiring-${Date.now()}`);

    const write = async (rel: string, content: string) => {
      const abs = path.join(tmpDir, rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf-8');
      return rel.replace(/\\/g, '/');
    };

    const relWebXml = await write(
      'src/main/webapp/WEB-INF/web.xml',
      [
        '<web-app>',
        '  <servlet>',
        '    <servlet-class>com.example.MyServlet</servlet-class>',
        '  </servlet>',
        '  <filter>',
        '    <filter-class>com.example.MyFilter</filter-class>',
        '  </filter>',
        '</web-app>',
        '',
      ].join('\n'),
    );

    await write(
      'src/main/java/com/example/MyServlet.java',
      [
        'package com.example;',
        'public class MyServlet {}',
        '',
      ].join('\n'),
    );

    await write(
      'src/main/java/com/example/MyFilter.java',
      [
        'package com.example;',
        'public class MyFilter {}',
        '',
      ].join('\n'),
    );

    await write('application.properties', 'demo.key=value\n');
    await write('application.yml', 'spring:\n  application:\n    name: demo\n');

    await write(
      'pom.xml',
      [
        '<project>',
        '  <dependencies>',
        '    <dependency>',
        '      <groupId>com.example</groupId>',
        '      <artifactId>demo</artifactId>',
        '      <version>1.0.0</version>',
        '    </dependency>',
        '  </dependencies>',
        '</project>',
        '',
      ].join('\n'),
    );

    await write('build.gradle', "dependencies { implementation 'com.example:demo:1.0.0' }\n");

    await write(
      'config/struts.xml',
      [
        '<struts>',
        '  <package name="default">',
        '    <action name="test" class="com.example.MyAction"/>',
        '  </package>',
        '</struts>',
        '',
      ].join('\n'),
    );
    await write('src/main/java/com/example/MyAction.java', 'package com.example; public class MyAction {}\n');

    await write(
      'config/dubbo-provider.xml',
      '<dubbo:service interface="com.example.DemoService" />\n',
    );
    await write(
      'config/motan-client.xml',
      '<motan:referer interface="com.example.DemoService" />\n',
    );

    await write(
      'mappers/UserMapper.xml',
      [
        '<mapper namespace="com.example.UserMapper">',
        '  <select id="find">SELECT 1</select>',
        '</mapper>',
        '',
      ].join('\n'),
    );

    try {
      const result = await runPipelineFromRepo(tmpDir, () => {});
      const rels = result.graph.relationships;

      const types = new Set(rels.map(r => r.type));
      expect(types.has('BIND_WEBXML')).toBe(true);
      expect(types.has('BIND_PROPERTIES')).toBe(true);
      expect(types.has('BIND_YAML')).toBe(true);
      expect(types.has('BIND_POM')).toBe(true);
      expect(types.has('BIND_GRADLE')).toBe(true);
      expect(types.has('BIND_STRUTS_XML')).toBe(true);
      expect(types.has('BIND_DUBBO_XML')).toBe(true);
      expect(types.has('BIND_MOTAN_XML')).toBe(true);
      expect(types.has('BIND_MYBATIS_XML')).toBe(true);

      const webXmlFile = result.graph.nodes.find(
        n => n.label === 'File' && n.properties.filePath === relWebXml,
      );
      expect(webXmlFile).toBeTruthy();

      const boundClassEdge = rels.find(r => r.type === 'BIND_WEBXML' && r.sourceId === (webXmlFile as any).id);
      expect(boundClassEdge).toBeTruthy();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 30000);
});
