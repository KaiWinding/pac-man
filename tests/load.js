// 把 src 下的普通脚本放进同一个上下文，像浏览器里那样共享顶层声明
const fs = require('fs'), path = require('path'), vm = require('vm');
module.exports = function load(names, expose) {
  const ctx = vm.createContext({ console });
  for (const n of names) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', n + '.js'), 'utf8'), ctx, { filename: n + '.js' });
  return vm.runInContext(`({${expose.join(',')}})`, ctx);
};
