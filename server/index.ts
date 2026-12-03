import { startHttp } from './http.js';

startHttp().catch(error => {
  console.error('启动失败：', error);
  process.exit(1);
});
