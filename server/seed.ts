import { Store } from './database.js';
import { canonicalYaml } from '../shared/case-schema.js';
import { offlineTemplate } from './generator.js';

export function seed(store: Store) {
  if (store.listCases().length) return;
  const requirements = [
    '测试酒店搜索功能，城市为上海，输入入住和离店日期，点击搜索，验证结果列表至少包含一家酒店。',
    '测试登录功能，输入正确的用户名student和密码test123456，验证登录成功。',
    '测试异常登录，输入错误密码，验证显示用户名或密码错误。',
  ];
  for (const requirement of requirements) {
    store.saveCase(canonicalYaml(offlineTemplate(requirement)), 'offline-template');
  }
}

if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  const store = new Store();
  seed(store);
  console.log(`已预置${store.listCases().length}条演示用例`);
  store.close();
}
