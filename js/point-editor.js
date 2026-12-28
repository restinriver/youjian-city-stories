/* 自建地点编辑器：锁定打开时的坐标，选择照片只做预览，提交时才写入。 */
(function (global) {
  const { Store, Media, Geo } = global;
  const $ = selector => document.querySelector(selector);
  const dialog = $('#point-editor'), form = $('#point-form');
  const name = $('#point-name'), desc = $('#point-desc'), error = $('#point-error');
  const input = $('#point-photo-input'), picker = $('#point-photo-picker'), preview = $('#point-photo-preview');
  const remove = $('#point-photo-remove'), hint = $('#point-photo-hint'), submit = $('#point-submit');
  let draft = null;

  function showPhoto(dataUrl, canRemove = !!dataUrl) {
    if (dataUrl) preview.src = dataUrl;
    else preview.removeAttribute('src');
    preview.hidden = !dataUrl;
    picker.classList.toggle('has-photo', !!dataUrl);
    picker.querySelector('.change-cover').hidden = !dataUrl;
    picker.setAttribute('aria-label', dataUrl ? '更换地点照片' : '上传地点照片');
    remove.hidden = !canRemove;
  }

  function updateForm() {
    const { original, saving, processing } = draft;
    for (const control of form.elements) control.disabled = saving;
    submit.disabled = saving || processing;
    submit.textContent = saving ? '正在保存…' : processing ? '正在处理照片…' : original ? '保存修改' : '保存打卡点';
    hint.textContent = processing ? '正在处理照片…' : '地点照片随打卡点保存。领取金币需另行完成照片打卡。';
  }

  function countDesc() { $('#point-desc-count').textContent = desc.value.length + ' / ' + desc.maxLength; }

  function open(original) {
    if (dialog.open) return;
    if (original && !original.custom) return global.App.toast('只能编辑自己创建的打卡点');
    const location = original || { ...Geo.loc };
    if (!Geo.isValidCoordinate(location) || (!original && !location.simulating && !Geo.isFresh(location))) {
      return global.App.toast('请先获取有效的当前位置');
    }
    const job = draft = { original, location, version: 0, saving: false, processing: false };
    form.reset();
    $('#point-editor-title').textContent = original ? '编辑打卡点' : '新建打卡点';
    const simulated = original ? original.demo : location.simulating;
    const accuracy = !original && !simulated && Number.isFinite(location.accuracy) ? ' · 精度约 ' + Math.ceil(location.accuracy) + ' 米' : '';
    $('#point-location-label').textContent = (original ? '原位置保持不变' : '已锁定当前位置') + (simulated ? ' · 模拟定位' : accuracy);
    $('#point-coords').textContent = [location.lat, location.lng].map(n => n.toFixed(6)).join(', ') + ' · WGS-84';
    name.value = original?.name || '';
    desc.value = original?.desc || '';
    error.textContent = '';
    countDesc();
    showPhoto(null, !!original?.coverId);
    updateForm();
    dialog.showModal();
    dialog.scrollTop = 0;
    if (original?.coverId) {
      Store.getMediaData(original.coverId).catch(() => null).then(row => {
        if (job !== draft || job.version || job.saving) return;
        if (row) showPhoto(row.dataUrl);
        else error.textContent = '原照片暂不可用，可以重新上传或移除。';
      });
    }
  }

  function close() {
    if (!draft || draft.saving) return;
    draft = null;
    dialog.close();
    form.reset();
    showPhoto(null);
  }

  async function selectPhoto() {
    const file = input.files[0], job = draft;
    input.value = '';
    if (!job || job.saving || !file) return;
    const version = ++job.version;
    error.textContent = '';
    job.processing = true;
    updateForm();
    try {
      const photo = await Media.prepare(file);
      if (job !== draft || job.version !== version) return;
      job.cover = photo;
      showPhoto(photo.dataUrl);
    } catch (err) {
      if (job === draft && job.version === version) error.textContent = err.message;
    } finally {
      if (job === draft && job.version === version) { job.processing = false; updateForm(); }
    }
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const job = draft;
    if (!job || job.saving || job.processing) return;
    if (!name.value.trim()) { error.textContent = '请填写打卡点名称'; name.focus(); return; }
    job.saving = true;
    error.textContent = '';
    updateForm();
    let saved;
    try {
      saved = await Store.saveCustomPoint({ original: job.original, location: job.location, name: name.value, desc: desc.value, cover: job.cover });
    } catch (err) {
      error.textContent = err.message || '保存失败，请重试';
      job.saving = false;
      updateForm();
      return;
    }
    job.saving = false;
    close();
    global.App.onPointSaved(saved, !!job.original);
  });
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.querySelectorAll('[data-point-cancel]').forEach(button => button.addEventListener('click', close));
  desc.addEventListener('input', countDesc);
  picker.addEventListener('click', () => input.click());
  input.addEventListener('change', selectPhoto);
  remove.addEventListener('click', () => {
    draft.version++;
    draft.cover = null;
    draft.processing = false;
    error.textContent = '';
    showPhoto(null);
    updateForm();
  });
  global.PointEditor = { open };
})(window);
