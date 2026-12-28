/* 专属云服务器客户端：接口与随附 Node 云服务一致，备份不会导出密钥。 */
(function (global) {
  const Store = global.Store;
  let syncing = false, autoTimer, autoDirty = false;
  const MAX_BYTES = 30 * 1024 * 1024, MAX_LOCAL_BYTES = 100 * 1024 * 1024;

  function config(value = Store.state.cloud) {
    const baseUrl = String(value.baseUrl || '').trim().replace(/\/+$/, '');
    let url;
    try { url = new URL(baseUrl); } catch (_) { throw new Error('请输入完整的云服务器 HTTP(S) 地址'); }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('服务器地址格式无效，请勿在地址中填写密钥、参数或片段');
    if (location.protocol === 'https:' && url.protocol !== 'https:') throw new Error('当前网站使用 HTTPS，云服务器也需要 HTTPS');
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value.space || '')) throw new Error('空间 ID 需以字母或数字开头，限 1–64 位字母、数字、下划线和连字符');
    if (!String(value.token || '').trim() || /[\r\n]/.test(value.token)) throw new Error('请填写服务器访问密钥');
    return { ...value, baseUrl };
  }
  async function request(path, { method = 'GET', body, settings, timeout = 45000 } = {}) {
    const c = config(settings), ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(c.baseUrl + '/api/v1/' + path, { method, cache: 'no-store', redirect: 'error',
        headers: { Authorization: 'Bearer ' + c.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body, signal: ctl.signal });
      const text = await res.text();
      if (text.length > MAX_BYTES) throw new Error('云端备份超过 30 MB 限制');
      let json; try { json = JSON.parse(text); } catch (_) { throw new Error('服务器未返回有效 JSON，请检查接口地址'); }
      if (!res.ok) throw new Error(json.error && json.error.message || ('服务器错误 HTTP ' + res.status));
      return json;
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('云服务器请求超时，请稍后重试');
      if (err instanceof TypeError) throw new Error('无法连接云服务器，请检查地址、HTTPS 和 CORS 来源配置');
      throw err;
    } finally { clearTimeout(timer); }
  }
  function emit(message, type = 'idle') { global.dispatchEvent(new CustomEvent('cloudstatus', { detail: { message, type } })); }
  async function test(settings) {
    const result = await request('health', { settings, timeout: 12000 });
    if (!result.ok || result.service !== 'youjian-cloud') throw new Error('服务协议不匹配，请部署随附的云服务');
    return result;
  }
  async function backup() {
    if (syncing) throw new Error('已有备份或恢复正在进行');
    const c = config(); clearTimeout(autoTimer); autoDirty = false; syncing = true; emit('正在打包照片并上传…', 'busy');
    try {
      const envelope = await Store.exportBackupAsync();
      const text = JSON.stringify(envelope);
      if (new Blob([text]).size > MAX_BYTES) throw new Error('备份已超过 30 MB，请先导出本地文件或扩展服务器存储方案');
      await request('backups/' + encodeURIComponent(c.space), { method: 'PUT', body: text, settings: c });
      Store.updateCloudStatus('备份成功', Date.now()); emit('云备份成功，照片和个人资料已同步', 'ok'); return envelope;
    } catch (err) { emit(err.message, 'error'); throw err; } finally { syncing = false; if (autoDirty) schedule(); }
  }
  async function download() {
    const c = config(); return request('backups/' + encodeURIComponent(c.space), { settings: c });
  }
  async function restore(envelope) {
    if (syncing) throw new Error('已有备份或恢复正在进行');
    clearTimeout(autoTimer); autoDirty = false; syncing = true; emit('正在恢复数据和照片…', 'busy');
    try { await Store.runExclusive(() => Store.importBackupAsync(envelope)); emit('数据与照片已恢复', 'ok'); }
    catch (err) { emit(err.message, 'error'); throw err; } finally { syncing = false; autoDirty = false; }
  }
  function schedule() {
    clearTimeout(autoTimer);
    const c = Store.state.cloud;
    if (!c.enabled || !c.autoSync) { autoDirty = false; return; }
    autoDirty = true;
    if (!navigator.onLine || syncing) return;
    autoTimer = setTimeout(() => backup().catch(() => {}), 1500);
  }
  async function exportFile() {
    const envelope = await Store.exportBackupAsync();
    const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' });
    if (blob.size > MAX_LOCAL_BYTES) throw new Error('本地备份超过 100 MB，请先在其他存储方案中归档照片');
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = '又见备份-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function readFile(file) {
    if (!file || file.size > MAX_LOCAL_BYTES) throw new Error('请选择 100 MB 内的又见 JSON 备份');
    let envelope; try { envelope = JSON.parse(await file.text()); } catch (_) { throw new Error('备份文件不是有效 JSON'); }
    return envelope;
  }
  function poiOptions() {
    const c = Store.state.cloud;
    if (!c.enabled || !c.baseUrl || c.useProxy === false) return {};
    const valid = config(c); return { proxyUrl: valid.baseUrl + '/api/v1/poi', token: valid.token };
  }
  global.addEventListener('online', schedule);
  global.Cloud = { config, test, backup, download, restore, schedule, exportFile, readFile, poiOptions,
    get busy() { return syncing; } };
})(window);
