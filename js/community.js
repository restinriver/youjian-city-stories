/* 个人资料、照片打卡、旅迹互动和云配置界面。社区互动默认仅保存在本机。 */
(function (global) {
  const Store = global.Store, Media = global.Media, Cloud = global.Cloud;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LOCAL_CATS = Object.keys(Store.CAT).filter(cat => cat !== '打卡');
  // 按 10 个打卡地类别派生的本地用户：纯本机生成，不联网、不写入 state。
  const LOCAL_USERS = {
    '景点': { name: '揽胜阿岚', tagline: '把每一处风景都走成自己的明信片。', topic: '#城市漫游',
      lines: ['今天在「{place}」慢慢走了一圈，熟悉的城市又有了新的视角。', '在「{place}」停了一会儿，把这一刻的风景收进心里。'] },
    '美食': { name: '寻味阿棠', tagline: '街角巷尾，总有一口热乎的在等我。', topic: '#好好吃饭',
      lines: ['在「{place}」吃到一口热乎的，今天的疲惫都被安抚了。', '「{place}」的味道刚刚好，值得专程再来一次。'] },
    '运动': { name: '晨跑小野', tagline: '用脚步丈量城市，汗水是最好的打卡。', topic: '#动起来',
      lines: ['在「{place}」活动了一下，出汗之后整个人都轻快了。', '绕着「{place}」走了一圈，身体和心情一起醒过来。'] },
    '学习': { name: '书页阿禾', tagline: '在安静的角落，把一页书读成一段旅程。', topic: '#安静充电',
      lines: ['在「{place}」安静待了一下午，把一页书读成了旅程。', '「{place}」的安静很适合充电，记下了几行喜欢的句子。'] },
    '购物': { name: '逛街阿栗', tagline: '不赶时间，慢慢挑一件喜欢的小物。', topic: '#今日小确幸',
      lines: ['在「{place}」慢慢逛，挑到了一件让心情变好的小物。', '「{place}」的角落总能发现惊喜，今天也没有空手而归。'] },
    '咖啡': { name: '嗜咖阿橙', tagline: '一杯刚好温热的咖啡，就是今天的快乐。', topic: '#一杯好咖啡',
      lines: ['在「{place}」点了一杯温热的咖啡，窗边的光刚好。', '「{place}」的香气很治愈，适合把时间放慢一点。'] },
    '文化': { name: '看展阿墨', tagline: '老建筑和旧故事，值得多停一会儿。', topic: '#看展去',
      lines: ['在「{place}」看了很久，旧故事比想象中更动人。', '「{place}」的细节值得慢慢看，像翻开一本旧书。'] },
    '娱乐': { name: '爱玩阿糖', tagline: '周末就该笑出声，把快乐存进记忆。', topic: '#快乐加倍',
      lines: ['在「{place}」笑了一整个下午，快乐原来这么简单。', '「{place}」的氛围太棒了，回家路上还在回味。'] },
    '交通': { name: '赶路阿舟', tagline: '站台与车窗之间，也藏着城市的风景。', topic: '#路上的风景',
      lines: ['路过「{place}」时抬头看了看，站台和车窗也是风景。', '在「{place}」等了一会儿，城市的节奏从身边流过。'] },
    '自然': { name: '看树阿青', tagline: '抬头看树，低头看影子，把好天气收好。', topic: '#公园留白',
      lines: ['在「{place}」抬头看树、低头看影子，把好天气收好了。', '「{place}」的绿色很舒服，给今天留了一个没有安排的下午。'] }
  };
  const LOCAL_MOODS = ['轻松', '满足', '元气满满', '有点小惊喜', '安静又踏实', '开心到冒泡', '意犹未尽', '被治愈了'];
  let feedFilter = 'all', pending = null, uploadVersion = 0, submitting = false, viewerRecord = null, lastFocus = null, discoverBatch = null;
  let mapMode = 'reality';
  const isOtherworld = () => mapMode === 'otherworld';
  const TAVERN_TEXT = {
    reality: {
      kicker: 'LITTLE MOMENTS, BIG CITY', title: '把相遇，留在旅迹',
      intro: '一张照片，一段走过城市的故事。',
      notice: '本机互动空间 · 本地用户随机打卡；你的旅迹可备份到专属云端。',
      challengeKicker: '本周灵感 / 无时间限制', challengeTitle: '城市的三次相遇',
      composeMain: '今天在哪里，遇见了好风景？', composeSub: '前往地图，上传照片留下旅迹 →',
      filters: { all: '发现', following: '关注', mine: '我的旅迹' },
      ownStory: '我的旅迹', feedNote: '随机播放 · 本地用户的打卡', mood: '心情：',
      mineTag: '我的旅迹', timePrefix: '本地用户 · '
    },
    otherworld: {
      kicker: 'THE WANDERER TAVERN', title: '酒馆',
      intro: '炉火、麦酒与传闻，都在这间异世界酒馆里。',
      notice: '本机酒馆 · 本地用户成了酒馆常客；故事墙与你的冒险手记都留在这里。',
      challengeKicker: '酒馆委托 / 无时间限制', challengeTitle: '酒馆委托',
      composeMain: '今天在哪里，写下新的冒险？', composeSub: '前往地图，上传照片写下冒险手记 →',
      filters: { all: '故事墙', following: '常客', mine: '我的冒险手记' },
      ownStory: '我的冒险手记', feedNote: '故事墙 · 酒馆传闻', mood: '酒客低语：',
      mineTag: '我的冒险手记', timePrefix: '酒馆常客 · '
    }
  };
  function modeText() { return TAVERN_TEXT[isOtherworld() ? 'otherworld' : 'reality']; }
  const toast = msg => global.App && global.App.toast(msg);
  function social() { return Store.state.social; }
  const PIXEL_AVATAR = '<img class="avatar-placeholder-icon" src="assets/pixel/ui/user.png" alt="默认头像" width="16" height="16" />';
  function avatarMarkup(avatar, label) {
    if (avatar && avatar.startsWith('media:')) return '<img class="avatar-photo" data-media="' + esc(avatar.slice(6)) + '" alt="' + esc(label || '用户头像') + '" />';
    if (avatar && /^assets\/pixel\/[\w./-]+\.png$/.test(avatar)) return '<img class="avatar-pixel" src="' + esc(avatar) + '" alt="' + esc(label || '用户头像') + '" />';
    return '<span class="avatar-placeholder">' + PIXEL_AVATAR + '</span>';
  }
  function ownPosts() {
    const p = Store.state.profile;
    return Store.state.checkins.filter(c => c.photoId && c.shared).map(c => ({ ...c, author: 'me', name: p.name, avatar: p.avatar,
      place: c.name, text: c.caption || '在这里，收集了一次新的相遇。', time: new Date(c.ts).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), likes: 0 }));
  }
  function localUsers() {
    return LOCAL_CATS.map(cat => {
      const user = LOCAL_USERS[cat];
      return { id: 'local:' + cat, name: user.name, cat, avatar: 'assets/pixel/ui/' + Store.CAT[cat].icon + '.png', tagline: user.tagline };
    });
  }
  function hashText(text) { let h = 2166136261; for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function localPosts() {
    const users = new Map(localUsers().map(u => [u.cat, u]));
    const stored = Store.state && Array.isArray(Store.state.pointsDB) ? Store.state.pointsDB : [];
    // V1.4.0 起高德/OSM 的附近真实地点只在内存 POI.nearby（不落 state.pointsDB）；发现池要合并它，否则没帖子。
    const nearby = global.POI && Array.isArray(global.POI.nearby) ? global.POI.nearby : [];
    const seen = new Set(), points = [];
    stored.concat(nearby).forEach(p => { if (p && p.id != null && !seen.has(p.id)) { seen.add(p.id); points.push(p); } });
    return points.filter(p => p && p.real && users.has(p.cat)).map(p => {
      const user = users.get(p.cat), meta = LOCAL_USERS[p.cat], seed = hashText(user.id + ':' + p.id);
      const line = meta.lines[seed % meta.lines.length].replace(/\{place\}/g, p.name);
      return { id: 'local:' + user.cat + ':' + p.id, author: user.id, name: user.name, avatar: user.avatar, cat: user.cat,
        place: p.name, tag: '#' + user.cat + ' ' + meta.topic,
        text: line, mood: LOCAL_MOODS[(seed >>> 3) % LOCAL_MOODS.length],
        time: modeText().timePrefix + user.cat, likes: 0 };
    });
  }
  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }
  const DISCOVER_COUNT = 6;
  function discoverPosts() { return shuffle(localPosts()).slice(0, DISCOVER_COUNT); }
  function getPost(id) { return ownPosts().find(p => p.id === id) || localPosts().find(p => p.id === id); }
  function renderProfile(fillForm = false) {
    const p = Store.state.profile;
    document.querySelectorAll('[data-profile-name]').forEach(node => { node.textContent = p.name; });
    document.querySelectorAll('[data-profile-avatar]').forEach(node => { node.innerHTML = avatarMarkup(p.avatar, p.name); });
    if (fillForm) { $('#profile-name').value = p.name; $('#profile-bio').value = p.bio; }
    Media.hydrate(document).catch(() => {});
  }
  function fillCloudForm() {
    const c = Store.state.cloud;
    $('#cloud-url').value = c.baseUrl; $('#cloud-space').value = c.space; $('#cloud-token').value = c.token;
    $('#cloud-auto').checked = c.autoSync; $('#cloud-proxy').checked = c.useProxy !== false;
    renderCloud();
  }
  function renderCloud() {
    const c = Store.state.cloud;
    $('#cloud-badge').textContent = c.enabled ? '已绑定' : '未绑定'; $('#cloud-badge').classList.toggle('connected', c.enabled);
    if (!Cloud.busy) $('#cloud-status').textContent = c.enabled ? (c.lastSyncStatus ? c.lastSyncStatus + ' · ' + new Date(c.lastSyncAt).toLocaleString('zh-CN') : '已绑定，尚未备份。可先点击“立即备份”。') : '填写地址后测试连接；需部署又见云端接口。';
    ['#btn-cloud-backup', '#btn-cloud-restore', '#btn-cloud-unbind'].forEach(s => { $(s).disabled = !c.enabled || Cloud.busy; });
  }
  function formCloud() { return { baseUrl: $('#cloud-url').value, space: $('#cloud-space').value, token: $('#cloud-token').value,
    autoSync: $('#cloud-auto').checked, useProxy: $('#cloud-proxy').checked, enabled: true }; }
  async function busyButton(button, label, fn) {
    if (button.disabled) return;
    const text = button.textContent; button.disabled = true; button.textContent = label;
    try { return await fn(); } catch (err) { toast(err.message || '操作失败，请重试'); }
    finally { button.disabled = false; button.textContent = text; renderCloud(); }
  }
  function goProfile() { document.querySelector('.tab[data-view="me"]').click(); $('#profile-settings').scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  function openModal(id) {
    lastFocus = document.activeElement; const overlay = $('#' + id); overlay.hidden = false;
    const card = overlay.querySelector('[role="dialog"]'); requestAnimationFrame(() => card.focus());
  }
  function cleanupPrepared(prepared) {
    if (!prepared || Object.prototype.hasOwnProperty.call(Store.state.achievement.usedPhotos || {}, prepared.id) || !Store.getMedia(prepared.id)) return;
    Store.removeMedia(prepared.id);
  }
  function closeModal(overlay) {
    if (submitting) return;
    if (overlay.id === 'checkin-modal') {
      uploadVersion += 1;
      try { cleanupPrepared(pending && pending.prepared); } catch (err) { toast(err.message); return; }
      pending = null;
    }
    overlay.hidden = true;
    if (lastFocus && lastFocus.isConnected) lastFocus.focus();
  }
  function openCheckin(point, submit) {
    if (pending || submitting) return;
    pending = { pointId: point.id, submit, prepared: null };
    $('#checkin-place').innerHTML = esc(point.name) + (global.Geo.loc.simulating ? ' · ' + global.PixelIcons.img('flag', { size: 14, alt: '' }) + ' 演示打卡' : '');
    $('#checkin-photo-input').value = ''; $('#checkin-caption').value = ''; $('#checkin-share').checked = true;
    $('#checkin-photo-preview').hidden = true; $('#checkin-photo-preview').removeAttribute('src');
    $('#photo-picker').classList.remove('has-photo'); $('#btn-photo-remove').hidden = true; $('#photo-size-hint').textContent = ''; $('#checkin-error').textContent = '';
    $('#btn-photo-submit').disabled = true; $('#btn-photo-submit').textContent = '先选择一张照片';
    openModal('checkin-modal');
  }
  async function selectPhoto(file) {
    if (!pending || !file) return;
    const version = ++uploadVersion;
    try { cleanupPrepared(pending.prepared); } catch (err) { toast(err.message); return; }
    pending.prepared = null; $('#checkin-photo-preview').hidden = true; $('#photo-picker').classList.remove('has-photo'); $('#btn-photo-remove').hidden = true;
    $('#btn-photo-submit').disabled = true; $('#btn-photo-submit').textContent = '正在处理照片…'; $('#checkin-error').textContent = '';
    try {
      const prepared = await Media.prepare(file, 'photo', pending.pointId);
      if (!pending || version !== uploadVersion) return;
      pending.prepared = prepared;
      $('#checkin-photo-preview').src = prepared.dataUrl; $('#checkin-photo-preview').hidden = false;
      $('#photo-picker').classList.add('has-photo'); $('#btn-photo-remove').hidden = false;
      $('#photo-size-hint').textContent = '已压缩 · ' + Math.round(prepared.dataUrl.length * .75 / 1024) + ' KB · 提交后保存';
      $('#btn-photo-submit').disabled = false; $('#btn-photo-submit').textContent = '保存照片，完成打卡 →';
    } catch (err) {
      if (!pending || version !== uploadVersion) return;
      pending.prepared = null; $('#checkin-error').textContent = err.message; $('#btn-photo-submit').textContent = '请重新选择照片';
    }
  }
  async function submitPhoto() {
    if (!pending || !pending.prepared || submitting) return;
    submitting = true; const job = pending;
    $('#btn-photo-submit').disabled = true; $('#btn-photo-submit').textContent = '正在保存照片…'; $('#checkin-error').textContent = '';
    $('#checkin-photo-input').disabled = true;
    try {
      const { point, result } = await Store.runExclusive(async () => {
        await Media.save(job.prepared);
        const point = Store.state.pointsDB.find(p => p.id === job.pointId);
        if (!point) throw new Error('地点已更新，请关闭后重新选择地点');
        const evidence = { photoId: job.prepared.id, photoVerified: true, caption: $('#checkin-caption').value,
          shared: $('#checkin-share').checked, simulated: !!global.Geo.loc.simulating,
          location: { lat: global.Geo.loc.lat, lng: global.Geo.loc.lng } };
        return { point, result: job.submit(point, evidence) };
      });
      pending = null; submitting = false; closeModal($('#checkin-modal'));
      global.App.finishCheckin(point, result);
      Cloud.schedule(); renderAll();
    } catch (err) { $('#checkin-error').textContent = err.message || '照片保存失败，请重试'; }
    finally { submitting = false; $('#checkin-photo-input').disabled = false; $('#btn-photo-submit').disabled = !pending || !pending.prepared; $('#btn-photo-submit').textContent = '保存照片，完成打卡 →'; }
  }

  function renderStories() {
    const p = Store.state.profile, following = social().following || [];
    $('#story-strip').innerHTML = '<button class="story" data-own-story><span class="story-ring own-story">' + avatarMarkup(p.avatar, p.name) + '</span><span>' + esc(modeText().ownStory) + '</span></button>' + localUsers().map(u => '<button class="story" data-story="' + esc(u.id) + '" title="' + esc(u.tagline) + '"><span class="story-ring">' + avatarMarkup(u.avatar, u.name) + '<i>' + (following.includes(u.id) ? global.PixelIcons.img('check', { size: 12, alt: '' }) : '+') + '</i></span><span>' + esc(u.name.slice(0, 5)) + '</span></button>').join('');
    Media.hydrate($('#story-strip')).catch(() => {});
  }
  function renderFeed(reshuffle) {
    if (reshuffle) discoverBatch = null;
    renderStories();
    const places = Object.keys(Store.state.achievement.visited || {}).length;
    $('#challenge-progress').innerHTML = Math.min(places, 3) + ' / 3 个地点' + (places >= 3 ? ' · 已达成 ' + global.PixelIcons.img('check', { size: 12, alt: '' }) : '');
    $('#challenge-bar').style.width = Math.min(100, places / 3 * 100) + '%';
    const following = social().following || [];
    let posts;
    if (feedFilter === 'mine') posts = ownPosts();
    else if (feedFilter === 'following') posts = localPosts().filter(p => following.includes(p.author));
    else { if (!discoverBatch) { const next = discoverPosts(); discoverBatch = next.length ? next : null; } posts = discoverBatch || []; }
    const wrap = $('#social-feed');
    if (!posts.length) {
      const mine = feedFilter === 'mine', follow = feedFilter === 'following';
      const title = mine ? '你的旅迹，从一张照片开始' : follow ? '关注一个喜欢的探索者' : '还没有可播放的本地打卡';
      const desc = mine ? '在地点范围内完成照片打卡，勾选加入旅迹。' : follow ? '在故事条或帖子右上角点关注，这里就会出现 TA 的本地打卡。' : '地图拉取到真实地点后，这里会随机播放本地用户的打卡故事。';
      const action = mine ? '去地图拍一张' : follow ? '看看城市故事' : '换一批';
      wrap.innerHTML = '<div class="feed-empty"><span>' + global.PixelIcons.img('sparkle', { size: 24, alt: '' }) + '</span><h3>' + (isOtherworld() && feedFilter === 'all' ? '故事墙还没有新的酒馆传闻' : title) + '</h3><p>' + desc + '</p><button class="btn btn-ghost" data-empty-action>' + action + '</button></div>'; return;
    }
    const bar = feedFilter === 'all' ? '<div class="discover-bar"><span class="discover-note">' + esc(modeText().feedNote) + '</span><button class="chip" data-shuffle-discover>换一批</button></div>' : '';
    wrap.innerHTML = bar + posts.map((p, i) => {
      const isMine = p.author === 'me', followed = following.includes(p.author), liked = !!social().likes[p.id];
      const interaction = (social().posts || []).find(row => row.id === p.id) || { comments: [] };
      const comments = Array.isArray(interaction.comments) ? interaction.comments : [];
      const body = isMine
        ? '<div class="feed-body"><span class="place-label">' + global.PixelIcons.img('pin', { size: 14, alt: '' }) + ' ' + esc(p.place) + '</span><p>' + esc(p.text) + '</p><span class="topic-label">' + esc(p.tag || '#又见城市 #照片打卡') + '</span></div>'
        : '<div class="feed-body"><span class="topic-label">' + esc(p.tag) + '</span><p>' + esc(p.text) + '</p><span class="mood-label">' + esc(modeText().mood) + esc(p.mood) + '</span></div>';
      const scene = isMine ? '<button class="feed-photo-button" data-view-photo="' + esc(p.photoId) + '"><img class="feed-photo real-photo" data-media="' + esc(p.photoId) + '" alt="' + esc(p.place) + '的打卡照片" loading="lazy" /></button>' : '';
      const authorAction = isMine ? '<span class="local-tag">' + esc(modeText().mineTag) + '</span>'
        : '<button class="follow-button ' + (followed ? 'following' : '') + '" data-follow="' + esc(p.author) + '" aria-pressed="' + followed + '">' + (followed ? '已关注' : '+ 关注') + '</button>';
      return '<article class="feed-card' + (isMine ? '' : ' discover-card') + '" data-post="' + esc(p.id) + '"' + (isMine ? '' : ' style="--bounce-i:' + i + '"') + '><div class="feed-author"><span class="avatar feed-avatar">' + avatarMarkup(p.avatar, p.name) + '</span><div><strong>' + esc(p.name) + '</strong><small>' + esc(p.time) + (p.simulated ? ' · 演示' : '') + '</small></div>' + authorAction + '</div>' +
        scene + body + '<div class="feed-actions"><button class="feed-action ' + (liked ? 'liked' : '') + '" data-like="' + esc(p.id) + '" aria-label="点赞这条旅迹" aria-pressed="' + liked + '">' + global.PixelIcons.img('heart', { size: 14, alt: '' }) + ' <span>' + (p.likes + (liked ? 1 : 0)) + '</span></button><button class="feed-action" data-comment="' + esc(p.id) + '" aria-label="评论这条旅迹">评论 <span>' + comments.length + '</span></button><button class="feed-action share-action" data-share-post="' + esc(p.id) + '">' + global.PixelIcons.img('arrow-right', { size: 14, alt: '' }) + ' 分享</button></div><div class="comment-area" id="comments-' + esc(p.id) + '" hidden>' + comments.slice(-8).map(c => '<p class="comment-line"><strong>' + esc(c.name) + '</strong> ' + esc(c.text) + '</p>').join('') + '<form class="comment-form" data-comment-form="' + esc(p.id) + '"><input maxlength="160" placeholder="说点友善的话…" aria-label="评论内容" required /><button type="submit" class="chip">发送</button></form><small class="field-hint">评论保存在本机，可随云备份恢复。</small></div></article>';
    }).join('');
    Media.hydrate(wrap).catch(() => {});
  }
  function changeSocial(fn) { Store.transaction(d => { fn(d.social); }); Cloud.schedule(); renderFeed(); renderTavern(); }

  function formatCooldown(ms) {
    const mins = Math.max(1, Math.ceil(ms / 60000));
    return mins >= 60 ? Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分' : mins + ' 分钟';
  }
  function renderBountyBoard() {
    const R = global.Rewards || {};
    const rules = R.OTHERWORLD_RULES || {};
    const bosses = typeof R.bosses === 'function' ? R.bosses() : [];
    const tasks = typeof R.storyTasks === 'function' ? R.storyTasks() : [];
    const friends = typeof R.friendsList === 'function' ? R.friendsList() : [];
    const logs = typeof R.huntLog === 'function' ? R.huntLog() : [];
    const bossRows = bosses.map(b => {
      const reward = b.kind === 'big' ? rules.bigBossReward : rules.smallBossReward;
      const state = b.defeated ? '已讨伐' : !b.unlocked ? '需点亮本章全部节点' : b.cooling ? '冷却中 ' + formatCooldown(b.remainingCooldownMs) : '可挑战';
      return '<li class="tavern-bounty__row' + (b.defeated ? ' is-done' : '') + '"><span class="tavern-bounty__name">' +
        global.PixelIcons.img(b.kind === 'big' ? 'ow-boss-big' : 'ow-boss-small', { size: 15, alt: '' }) + ' ' + esc(b.name) +
        ' <span class="tag">' + esc(b.kindName) + '</span></span><small>' + esc(b.pointName) + ' · 基础停留 ' +
        Math.round(b.baseMinutes) + ' 分钟 · 首杀 ' + (reward ? reward.coins + ' 金 / ' + reward.exp + ' 经验 / ' + reward.attrPoints + ' 属性点' : '奖励') +
        '</small><span class="tavern-state">' + esc(state) + '</span></li>';
    }).join('');
    const taskRows = tasks.map(t => '<li class="tavern-task' + (t.done ? ' is-done' : '') + '"><strong>' + esc(t.npcName || 'NPC') +
      '</strong> → 在「' + esc(t.targetPointName) + '」照片打卡 <span class="tavern-state">' +
      (t.done ? '已完成 · 已成好友' : '进行中') + '</span></li>').join('');
    const friendRows = friends.map(f => '<li class="tavern-friend"><strong>' + esc(f.name) +
      '</strong> 伙伴强度 ' + esc(String(f.strength)) + '<button class="chip" data-tavern-companion="' + esc(f.id) + '">' +
      (f.companion ? '取消同行' : '同行') + '</button></li>').join('');
    const logRows = logs.slice(0, 5).map(row => '<li class="tavern-log' + (row.win ? ' is-win' : ' is-lose') + '">' +
      esc(new Date(row.ts).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })) +
      ' · ' + esc(row.bossName) + ' · ' + (row.win ? '胜利' : '败北 · 扣 ' + row.coinsLost + ' 金币') +
      (row.firstKill ? ' · 首杀 +' + row.rewardCoins + ' 金币' : '') + '</li>').join('');
    $('#tavern-bounty').innerHTML = '<div class="tavern-title"><h3>' + global.PixelIcons.img('ow-deco-compass', { size: 16, alt: '' }) +
      ' 悬赏板</h3><span class="muted">5 个 BOSS 悬赏单 · 故事任务</span></div>' +
      (bossRows ? '<ul class="tavern-bounty__list">' + bossRows + '</ul>' : '<p class="muted">当前地点库还没有可讨伐的 BOSS NPC。</p>') +
      '<h4 class="tavern-subtitle">故事任务</h4>' +
      (taskRows ? '<ul class="tavern-task__list">' + taskRows + '</ul>' : '<p class="muted">在异世界地图靠近任务 NPC 对话领取故事任务。</p>') +
      (friendRows ? '<h4 class="tavern-subtitle">好友同行</h4><ul class="tavern-friend__list">' + friendRows + '</ul>' : '') +
      '<h4 class="tavern-subtitle">讨伐记录</h4>' +
      (logRows ? '<ul class="tavern-log__list">' + logRows + '</ul>' : '<p class="muted">还没有讨伐记录。</p>');
  }
  function renderRegulars() {
    const following = social().following || [];
    $('#tavern-regulars').innerHTML = '<div class="tavern-title"><h3>' + global.PixelIcons.img('user', { size: 16, alt: '' }) +
      ' 常客</h3><span class="muted">酒馆常客 · 本地用户名单</span></div><ul class="tavern-regulars__list">' +
      localUsers().map(u => '<li class="tavern-regular"><span class="avatar tavern-avatar">' + avatarMarkup(u.avatar, u.name) +
        '</span><div><strong>' + esc(u.name) + '</strong><small>' + esc(u.tagline) + '</small></div>' +
        '<button class="follow-button ' + (following.includes(u.id) ? 'following' : '') + '" data-follow="' + esc(u.id) +
        '" aria-pressed="' + following.includes(u.id) + '">' + (following.includes(u.id) ? '已关注' : '+ 关注') + '</button></li>').join('') + '</ul>';
  }
  function renderTavern() {
    const panels = $('#tavern-panels');
    if (!panels) return;
    panels.hidden = !isOtherworld();
    if (!isOtherworld()) return;
    if ($('#tavern-bounty')) renderBountyBoard();
    if ($('#tavern-regulars')) renderRegulars();
    Media.hydrate(panels).catch(() => {});
  }
  // 现实地图 / 异世界地图：旅迹页签与页内词条在「旅迹」/「酒馆」间切换。
  function applyModeLabels() {
    const text = modeText(), set = (sel, value) => { const el = $(sel); if (el) el.textContent = value; };
    set('#social-kicker', text.kicker); set('#social-title', text.title);
    set('#social-intro', text.intro); set('#social-notice', text.notice);
    set('#challenge-kicker', text.challengeKicker); set('#challenge-title', text.challengeTitle);
    set('#compose-main', text.composeMain); set('#compose-sub', text.composeSub);
    document.querySelectorAll('#feed-filters [data-feed-filter]').forEach(btn => {
      const key = btn.dataset.feedFilter;
      if (text.filters[key]) btn.textContent = text.filters[key];
    });
    const tab = document.querySelector('.tab[data-view="social"]');
    if (tab) {
      const label = tab.querySelector('.lb'); if (label) label.textContent = isOtherworld() ? '酒馆' : '旅迹';
      tab.setAttribute('aria-label', isOtherworld() ? '酒馆' : '旅迹');
    }
    const socialView = $('#view-social'); if (socialView) socialView.setAttribute('aria-label', isOtherworld() ? '酒馆' : '旅迹');
  }
  function setMapMode(mode) {
    mapMode = mode === 'otherworld' ? 'otherworld' : 'reality';
    applyModeLabels();
    renderTavern();
    renderFeed(true);
  }
  function togglePoint(pointId) {
    const p = Store.state.pointsDB.find(p => p.id === pointId) || (social().savedPoints || {})[pointId]; if (!p) return;
    let saved;
    Store.transaction(d => { d.social.savedPoints = d.social.savedPoints || {}; saved = !Object.prototype.hasOwnProperty.call(d.social.savedPoints, pointId); if (saved) d.social.savedPoints[pointId] = p; else delete d.social.savedPoints[pointId]; });
    Cloud.schedule(); toast(saved ? '已加入想去清单' : '已移出想去清单'); if (global.App) global.App.renderAll();
  }
  async function openPhoto(photoId) {
    const row = await Store.getMediaData(photoId).catch(() => null);
    if (!row) return toast('照片未在本机保存，请从完整云备份恢复');
    const place = Store.state.pointsDB.find(p => p.coverId === photoId);
    viewerRecord = place || Store.state.checkins.find(c => c.photoId === photoId) || Object.values(Store.state.souvenirs).find(s => s.photoId === photoId);
    $('#viewer-title').textContent = viewerRecord ? viewerRecord.name : '城市的相遇'; $('#viewer-image').src = row.dataUrl;
    $('#viewer-caption').textContent = place ? place.desc : viewerRecord && viewerRecord.caption || '把这次相遇，收藏成一张照片明信片。';
    $('#btn-postcard').hidden = !viewerRecord || !viewerRecord.ts; openModal('photo-viewer');
  }
  async function sharePost(id) {
    const p = getPost(id); if (!p) return;
    const text = '又见 · ' + p.place + '\n' + p.text + (p.mood ? '\n心情：' + p.mood : '') + (p.author === 'me' && p.simulated ? '\n（演示照片打卡）' : '');
    try {
      if (navigator.share) await navigator.share({ title: '又见 · ' + p.place, text });
      else if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); toast('旅迹文字已复制，可以发给朋友'); }
      else toast('此浏览器不支持分享，请使用照片明信片下载');
    } catch (err) { if (err.name !== 'AbortError') toast('分享暂不可用，可下载照片明信片'); }
  }
  function previewBackup(envelope) {
    if (!envelope || envelope.format !== 'youjian-backup' || envelope.version !== 1 || !envelope.state || !Array.isArray(envelope.media)) throw new Error('备份格式无效');
    const s = envelope.state;
    return confirm('恢复会替换本机的资料、打卡和互动数据。\n备份时间：' + new Date(envelope.createdAt).toLocaleString('zh-CN') + '\n照片：' + envelope.media.length + ' 张\n打卡记录：' + (Array.isArray(s.checkins) ? s.checkins.length : 0) + ' 条\n建议先导出当前数据，再恢复。是否继续？');
  }
  function afterRestore() { fillCloudForm(); renderProfile(true); global.App.reloadState(); renderAll(); }

  function init() {
    renderProfile(true); fillCloudForm();
    $('#btn-profile-top').addEventListener('click', goProfile); document.querySelectorAll('[data-edit-profile]').forEach(b => b.addEventListener('click', goProfile));
    ['#btn-avatar', '#btn-avatar-upload'].forEach(s => $(s).addEventListener('click', () => $('#avatar-input').click()));
    $('#avatar-input').addEventListener('change', async e => {
      const file = e.target.files[0]; if (!file) return;
      await busyButton($('#btn-avatar-upload'), '正在保存头像…', async () => {
        const prepared = await Media.prepare(file, 'avatar'); await Media.save(prepared);
        const old = Store.state.profile.avatar;
        try { Store.setProfile({ avatar: 'media:' + prepared.id }); } catch (err) { Store.removeMedia(prepared.id); throw err; }
        if (old.startsWith('media:')) Store.removeMedia(old.slice(6)); renderProfile(); renderFeed(); Cloud.schedule(); toast('自定义头像已更新');
      }); e.target.value = '';
    });
    $('#profile-form').addEventListener('submit', e => { e.preventDefault(); try { Store.setProfile({ name: $('#profile-name').value, bio: $('#profile-bio').value }); renderAll(); Cloud.schedule(); toast('个人资料已保存'); } catch (err) { toast(err.message); } });
    $('#cloud-form').addEventListener('submit', e => { e.preventDefault(); busyButton(e.submitter, '正在验证…', async () => { const c = Cloud.config(formCloud()); await Cloud.test(c); Store.setCloud(c); renderCloud(); toast('云服务器已绑定，可以立即备份'); }); });
    $('#btn-cloud-test').addEventListener('click', e => busyButton(e.currentTarget, '连接中…', async () => { await Cloud.test(formCloud()); $('#cloud-status').textContent = '连接成功，鉴权和跨域配置正常。保存绑定后可备份。'; toast('云服务器连接成功'); }));
    $('#btn-token-toggle').addEventListener('click', e => { const input = $('#cloud-token'); input.type = input.type === 'password' ? 'text' : 'password'; e.currentTarget.textContent = input.type === 'password' ? '显示' : '隐藏'; });
    $('#btn-cloud-backup').addEventListener('click', e => busyButton(e.currentTarget, '备份中…', async () => { await Cloud.backup(); toast('云备份成功'); }));
    $('#btn-cloud-restore').addEventListener('click', e => busyButton(e.currentTarget, '读取备份…', async () => { const envelope = await Cloud.download(); if (!previewBackup(envelope)) return; await Cloud.restore(envelope); afterRestore(); toast('已从云端恢复数据和照片'); }));
    $('#btn-cloud-unbind').addEventListener('click', () => { Store.setCloud({ enabled: false, token: '' }); fillCloudForm(); toast('已解除绑定，云端备份仍保留'); });
    global.addEventListener('cloudstatus', e => { $('#cloud-status').textContent = e.detail.message; $('#cloud-status').classList.toggle('form-error', e.detail.type === 'error'); renderCloud(); });
    $('#btn-export').addEventListener('click', e => busyButton(e.currentTarget, '正在打包…', async () => { await Cloud.exportFile(); toast('完整备份已导出'); }));
    $('#btn-import').addEventListener('click', () => $('#backup-input').click());
    $('#backup-input').addEventListener('change', async e => { const file = e.target.files[0]; if (!file) return; try { const envelope = await Cloud.readFile(file); if (previewBackup(envelope)) { await Cloud.restore(envelope); afterRestore(); toast('备份导入成功'); } } catch (err) { toast(err.message); } e.target.value = ''; });
    $('#checkin-photo-input').addEventListener('change', e => selectPhoto(e.target.files[0]));
    $('#btn-photo-remove').addEventListener('click', () => { if (submitting) return; try { cleanupPrepared(pending && pending.prepared); } catch (err) { toast(err.message); return; } uploadVersion++; if (pending) pending.prepared = null; $('#checkin-photo-input').value = ''; $('#checkin-photo-preview').hidden = true; $('#photo-picker').classList.remove('has-photo'); $('#btn-photo-remove').hidden = true; $('#photo-size-hint').textContent = ''; $('#btn-photo-submit').disabled = true; $('#btn-photo-submit').textContent = '先选择一张照片'; });
    $('#btn-photo-submit').addEventListener('click', submitPhoto);
    document.querySelectorAll('.modal-overlay').forEach(overlay => { overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('[data-close-modal]')) closeModal(overlay); }); });
    document.addEventListener('keydown', e => { const overlay = Array.from(document.querySelectorAll('.modal-overlay')).find(n => !n.hidden); if (!overlay) return; if (e.key === 'Escape') closeModal(overlay); if (e.key === 'Tab') { const focusable = Array.from(overlay.querySelectorAll('button:not([disabled]),input:not([hidden]):not([disabled]),textarea:not([disabled]),[tabindex="0"]')).filter(n => n.getClientRects().length); const first = focusable[0], last = focusable[focusable.length - 1]; if (!first) return; if (e.shiftKey && (document.activeElement === first || document.activeElement === overlay.querySelector('[role="dialog"]'))) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } } });
    $('#btn-compose').addEventListener('click', () => { document.querySelector('.tab[data-view="map"]').click(); toast('到达地点后，上传照片留下旅迹'); });
    $('#feed-filters').addEventListener('click', e => { const b = e.target.closest('[data-feed-filter]'); if (!b) return; feedFilter = b.dataset.feedFilter; if (feedFilter === 'all') discoverBatch = null; $('#feed-filters').querySelectorAll('button').forEach(n => n.classList.toggle('active', n === b)); renderFeed(); });
    $('#story-strip').addEventListener('click', e => { const b = e.target.closest('[data-story]'); if (e.target.closest('[data-own-story]')) { $('#feed-filters [data-feed-filter="mine"]').click(); return; } if (b) { changeSocial(s => { const list = s.following || []; s.following = list.includes(b.dataset.story) ? list.filter(id => id !== b.dataset.story) : [...list, b.dataset.story]; }); } });
    $('#social-feed').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.hasAttribute('data-empty-action')) { if (feedFilter === 'mine') return $('#btn-compose').click(); if (feedFilter === 'following') return $('#feed-filters [data-feed-filter="all"]').click(); discoverBatch = null; return renderFeed(); }
        if (b.hasAttribute('data-shuffle-discover')) { discoverBatch = null; return renderFeed(); }
        if (b.dataset.follow) return changeSocial(s => { const list = s.following || []; s.following = list.includes(b.dataset.follow) ? list.filter(id => id !== b.dataset.follow) : [...list, b.dataset.follow]; });
        if (b.dataset.like) return changeSocial(s => { s.likes[b.dataset.like] = !s.likes[b.dataset.like]; });
        if (b.dataset.comment) { const area = document.getElementById('comments-' + b.dataset.comment); area.hidden = !area.hidden; if (!area.hidden) area.querySelector('input').focus(); return; }
        if (b.dataset.sharePost) sharePost(b.dataset.sharePost);
      } catch (err) { toast(err.message); }
    });
    $('#social-feed').addEventListener('submit', e => { const form = e.target.closest('[data-comment-form]'); if (!form) return; e.preventDefault(); const text = form.querySelector('input').value.trim(); if (!text) return; try { const id = form.dataset.commentForm; changeSocial(s => { let row = s.posts.find(p => p.id === id); if (!row) { row = { id, comments: [] }; s.posts.push(row); } row.comments = [...(row.comments || []), { id: Store.uid(), name: Store.state.profile.name, text: text.slice(0, 160), ts: Date.now() }].slice(-50); }); const area = document.getElementById('comments-' + id); area.hidden = false; area.querySelector('input').focus(); } catch (err) { toast(err.message); } });
    const tavern = $('#tavern-panels');
    if (tavern) tavern.addEventListener('click', e => {
      const follow = e.target.closest('[data-follow]');
      if (follow) { changeSocial(s => { const list = s.following || []; s.following = list.includes(follow.dataset.follow) ? list.filter(id => id !== follow.dataset.follow) : [...list, follow.dataset.follow]; }); return; }
      const comp = e.target.closest('[data-tavern-companion]');
      if (comp) {
        try {
          const R = global.Rewards; if (!R || typeof R.friendsList !== 'function') return;
          const current = R.friendsList().find(f => f.id === comp.dataset.tavernCompanion);
          const next = current && current.companion ? '' : comp.dataset.tavernCompanion;
          R.setCompanion(next); renderTavern(); if (global.App) global.App.renderAll(); Cloud.schedule();
          toast(next ? '已同行：伙伴强度已加入属性强度' : '已取消同行');
        } catch (err) { toast(err.message); }
      }
    });
    document.addEventListener('click', e => { const b = e.target.closest('[data-view-photo]'); if (b) openPhoto(b.dataset.viewPhoto); const save = e.target.closest('[data-save-point]'); if (save) { try { togglePoint(save.dataset.savePoint); } catch (err) { toast(err.message); } } });
    $('#btn-postcard').addEventListener('click', e => busyButton(e.currentTarget, '正在制作明信片…', async () => { if (!viewerRecord) return; const blob = await Media.postcard(viewerRecord); if (!blob) throw new Error('明信片生成失败'); const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = '又见-' + viewerRecord.name + '.jpg'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast('照片明信片已下载'); }));
  }
  function renderAll() { renderProfile(); renderCloud(); renderFeed(); renderTavern(); }
  global.Community = { init, renderAll, renderFeed, renderProfile, openCheckin, openPhoto, togglePoint, localUsers, localPosts, discoverPosts, setMapMode, renderTavern, applyModeLabels };
})(window);
