/**
 * ApplyFlow – application form automation (frontend prototype).
 * LocalStorage is NOT secure storage: use test data only.
 */
(() => {
  'use strict';

  /* ================= 1. Constants & state ================= */
  const STORAGE_KEY = 'applyflow.applications.v1';
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const FILE_TYPES = ['pdf', 'doc', 'docx'];
  const STATUSES = ['Pending', 'Approved', 'Rejected'];
  const EXPERIENCE = ['Fresher', '1-2 years', '3-5 years', '6-10 years', '10+ years'];
  const POSITIONS = [
    'Frontend Developer', 'Backend Developer', 'Full Stack Developer', 'UI/UX Designer',
    'Data Analyst', 'QA Engineer', 'HR Executive', 'Marketing Executive'
  ];

  /** Column headings and record keys used by the CSV export. */
  const CSV_COLUMNS = [
    ['Application ID', 'id'], ['Submitted At', 'submittedAt'], ['Status', 'status'],
    ['Full Name', 'fullName'], ['Date of Birth', 'dob'], ['Email', 'email'], ['Mobile', 'mobile'],
    ['Gender', 'gender'], ['City', 'city'], ['Address', 'address'],
    ['Qualification', 'qualification'], ['Specialization', 'specialization'],
    ['Institution', 'institution'], ['Passing Year', 'passingYear'],
    ['Score', 'score'], ['Score Type', 'scoreType'], ['Applying For', 'position'],
    ['Experience', 'experience'], ['Previous Company', 'company'],
    ['Expected Salary (INR)', 'salary'], ['Technical Skills', 'skills'],
    ['Resume File', 'resumeName']
  ];

  let isSubmitting = false;
  let lastSubmittedId = null;
  let detailsId = null;
  let confirmAction = null;
  let loadingTimer = null;

  /* ================= 2. DOM helpers ================= */
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => document.querySelectorAll(selector);

  /** Creates an element. Text is set with textContent, so user input is never parsed as HTML. */
  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const form = $('#applicationForm');
  const submitBtn = $('#submitBtn');
  const resetBtn = $('#resetBtn');

  /* ================= 3. Storage ================= */
  /** Returns saved records, or null if storage is unreadable (so it is never overwritten). */
  function loadRecords() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (!Array.isArray(data)) return null;
      return data.filter((r) => r && typeof r.id === 'string');
    } catch (error) {
      console.error('Could not read applications:', error);
      return null;
    }
  }

  function saveRecords(records) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
      return true;
    } catch (error) {
      console.error('Could not save applications:', error);
      toast('Could not save. Browser storage may be full or blocked.', 'error');
      return false;
    }
  }

  const getRecords = () => loadRecords() || [];
  const findRecord = (id) => getRecords().find((r) => r.id === id);

  /* ================= 4. Utilities ================= */
  const pad = (n) => String(n).padStart(2, '0');
  const dateStamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const formatDateTime = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const formatMoney = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
  const formatSize = (bytes) => bytes < 1048576
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1048576).toFixed(2)} MB`;

  /** Last 10 digits, so "+91 98765 43210" and "9876543210" count as the same number. */
  const phoneKey = (value) => value.replace(/\D/g, '').slice(-10);

  function generateId(records, now) {
    let id;
    do {
      const random = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase();
      id = `APP-${dateStamp(now)}-${random.padStart(6, '0').slice(-6)}`;
    } while (records.some((r) => r.id === id));
    return id;
  }

  function toast(message, type = 'info') {
    const node = el('div', { className: `toast ${type}`, textContent: message });
    $('#toasts').append(node);
    setTimeout(() => node.remove(), 4500);
  }

  /* ================= 5. Validation ================= */
  const value = (name) => form.elements[name].value.trim();
  const required = (v, label) => (v ? '' : `${label} is required.`);
  const minText = (v, label, min) =>
    required(v, label) || (v.length < min ? `${label} needs at least ${min} characters.` : '');

  function ageFrom(dob) {
    const birth = new Date(`${dob}T00:00:00`);
    const today = new Date();
    let age = today.getFullYear() - birth.getFullYear();
    const beforeBirthday = today.getMonth() < birth.getMonth() ||
      (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
    if (beforeBirthday) age -= 1;
    return age;
  }

  /** One rule per field. Each returns an error message, or '' when the value is valid. */
  const validators = {
    fullName: () => minText(value('fullName'), 'Full name', 2) ||
      (/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(value('fullName')) ? '' : 'Use letters, spaces, dots, apostrophes or hyphens only.'),
    dob: () => {
      const v = value('dob');
      if (!v) return 'Enter a complete date of birth.';
      const age = ageFrom(v);
      return age >= 18 && age <= 70 ? '' : 'Applicant age must be between 18 and 70.';
    },
    email: () => required(value('email'), 'Email') ||
      (/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[A-Za-z]{2,}$/.test(value('email')) ? '' : 'Enter a valid email address.'),
    mobile: () => {
      const v = value('mobile').replace(/[\s()-]/g, '');
      return required(v, 'Mobile number') ||
        (/^(\+\d{1,3})?\d{10}$/.test(v) ? '' : 'Enter 10 digits, with an optional +country code.');
    },
    gender: () => required(value('gender'), 'Gender'),
    city: () => minText(value('city'), 'City', 2),
    address: () => minText(value('address'), 'Address', 10),
    qualification: () => required(value('qualification'), 'Qualification'),
    specialization: () => minText(value('specialization'), 'Specialization', 2),
    institution: () => minText(value('institution'), 'Institution name', 2),
    passingYear: () => {
      const year = Number(value('passingYear'));
      const current = new Date().getFullYear();
      if (!Number.isInteger(year) || year < 1970 || year > current) return `Enter a year from 1970 to ${current}.`;
      const birthYear = Number(value('dob').slice(0, 4));
      return birthYear && year < birthYear + 14 ? 'Passing year does not match your date of birth.' : '';
    },
    score: () => {
      const v = value('score');
      const max = value('scoreType') === 'CGPA' ? 10 : 100;
      const n = Number(v);
      return v !== '' && n >= 0 && n <= max ? '' : `Enter a value from 0 to ${max}.`;
    },
    position: () => required(value('position'), 'Position'),
    experience: () => required(value('experience'), 'Experience'),
    company: () => (value('experience') === 'Fresher' ? '' : minText(value('company'), 'Previous company', 2)),
    salary: () => {
      const n = Number(value('salary'));
      return Number.isInteger(n) && n > 0 && n <= 1e9 ? '' : 'Enter a whole amount greater than 0.';
    },
    skills: () => minText(value('skills'), 'Technical skills', 2),
    resume: () => {
      const file = form.elements.resume.files[0];
      if (!file) return 'Please attach your resume.';
      const extension = file.name.split('.').pop().toLowerCase();
      if (!FILE_TYPES.includes(extension)) return 'Only PDF, DOC or DOCX files are allowed.';
      if (file.size === 0) return 'This file is empty.';
      return file.size > MAX_FILE_BYTES ? `File is ${formatSize(file.size)}. The limit is 2 MB.` : '';
    },
    declaration: () => (form.elements.declaration.checked ? '' : 'Please accept the declaration.')
  };

  /** Validates one field and updates its message and ARIA state. */
  function validateField(name) {
    const input = form.elements[name];
    const field = input.closest('.field');
    const message = validators[name]();
    const skipped = name === 'company' && input.disabled;
    field.classList.toggle('invalid', Boolean(message));
    field.classList.toggle('valid', !message && !skipped);
    input.setAttribute('aria-invalid', String(Boolean(message)));
    $(`#${name}-error`).textContent = message;
    return !message;
  }

  /** Progress = share of applicable required fields that currently pass validation. */
  function updateProgress() {
    const names = Object.keys(validators).filter((n) => !(n === 'company' && value('experience') === 'Fresher'));
    const done = names.filter((n) => !validators[n]()).length;
    const percent = Math.round((done / names.length) * 100);
    $('#progressFill').style.width = `${percent}%`;
    $('#progressText').textContent = `${percent}%`;
    $('#progressBar').setAttribute('aria-valuenow', percent);
  }

  /* ================= 6. Form behaviour ================= */
  function syncCompanyField() {
    const fresher = value('experience') === 'Fresher';
    const input = form.elements.company;
    input.disabled = fresher;
    $('#companyReq').hidden = fresher;
    if (fresher) {
      input.value = '';
      input.removeAttribute('aria-invalid');
      input.closest('.field').classList.remove('invalid', 'valid');
      $('#company-error').textContent = '';
    }
  }

  function updateFilePreview() {
    const file = form.elements.resume.files[0];
    $('#filePreview').hidden = !file;
    $('#fileName').textContent = file ? `📄 ${file.name} (${formatSize(file.size)})` : '';
  }

  function handleFieldChange(event) {
    const { name, type } = event.target;
    if (name === 'experience') syncCompanyField();
    if (name === 'resume') updateFilePreview();
    if (name === 'scoreType') form.elements.score.max = value('scoreType') === 'CGPA' ? 10 : 100;

    const target = name === 'scoreType' ? 'score' : name;
    // While typing, only re-check fields already marked, to avoid early error messages.
    const field = event.target.closest('.field');
    const touched = field && (field.classList.contains('invalid') || field.classList.contains('valid'));
    const immediate = event.type !== 'input' || ['checkbox', 'file'].includes(type);
    if (validators[target] && (immediate || touched)) validateField(target);
    // Passing year depends on date of birth.
    if (name === 'dob' && value('passingYear')) validateField('passingYear');
    updateProgress();
  }

  function clearForm() {
    form.reset();
    form.querySelectorAll('.field').forEach((f) => f.classList.remove('invalid', 'valid'));
    form.querySelectorAll('.error').forEach((e) => { e.textContent = ''; });
    form.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
    form.elements.score.max = 100;
    syncCompanyField();
    updateFilePreview();
    updateProgress();
  }

  function setSubmitting(state) {
    isSubmitting = state;
    submitBtn.disabled = state;
    resetBtn.disabled = state;
    form.querySelectorAll('fieldset').forEach((f) => { f.disabled = state; });
    submitBtn.classList.toggle('loading', state);
    submitBtn.querySelector('.btn-label').textContent = state ? 'Submitting…' : 'Submit Application';
  }

  /** A duplicate is the same email or mobile number applying for the same position. */
  function findDuplicate(records, data) {
    return records.find((r) => r.position === data.position &&
      (r.email === data.email || phoneKey(r.mobile) === phoneKey(data.mobile)));
  }

  function collectData() {
    const data = {};
    CSV_COLUMNS.forEach(([, key]) => {
      if (form.elements[key]) data[key] = value(key);
    });
    const file = form.elements.resume.files[0];
    data.email = data.email.toLowerCase();
    data.resumeName = file.name;
    data.resumeSize = file.size;
    return data;
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    const invalid = Object.keys(validators).filter((name) => !validateField(name));
    updateProgress();
    if (invalid.length) {
      toast(`Please correct ${invalid.length} field(s).`, 'error');
      form.elements[invalid[0]].focus();
      return;
    }

    const data = collectData();
    setSubmitting(true);

    // The short delay stands in for a server request and shows the loading state.
    setTimeout(() => {
      try {
        const records = loadRecords(); // read at save time to include other tabs' entries
        if (records === null) {
          toast('Saved data is unreadable, so nothing was written.', 'error');
          return;
        }
        const duplicate = findDuplicate(records, data);
        if (duplicate) {
          toast(`Duplicate: you already applied for this position (${duplicate.id}).`, 'error');
          return;
        }
        const now = new Date();
        const record = { id: generateId(records, now), submittedAt: now.toISOString(), status: 'Pending', ...data };
        if (!saveRecords([record, ...records])) return;

        lastSubmittedId = record.id;
        clearForm();
        renderDashboard();
        $('#successId').textContent = record.id;
        $('#successTime').textContent = `Recorded on ${formatDateTime(record.submittedAt)}`;
        $('#successModal').showModal();
        toast('Application saved successfully.', 'success');
      } finally {
        setSubmitting(false);
      }
    }, 800);
  }

  /* ================= 7. Dashboard rendering ================= */
  function getFilteredRecords() {
    const query = $('#search').value.trim().toLowerCase();
    const position = $('#filterPosition').value;
    const experience = $('#filterExperience').value;
    const status = $('#filterStatus').value;

    return getRecords().filter((r) =>
      (!query || r.fullName.toLowerCase().includes(query) || r.id.toLowerCase().includes(query)) &&
      (!position || r.position === position) &&
      (!experience || r.experience === experience) &&
      (!status || r.status === status));
  }

  function renderStats(records) {
    const today = dateStamp(new Date());
    const count = (status) => records.filter((r) => r.status === status).length;
    $('#statTotal').textContent = records.length;
    $('#statToday').textContent = records.filter((r) => dateStamp(new Date(r.submittedAt)) === today).length;
    $('#statPending').textContent = count('Pending');
    $('#statApproved').textContent = count('Approved');
    $('#statRejected').textContent = count('Rejected');

    const rows = POSITIONS
      .map((name) => ({ name, total: records.filter((r) => r.position === name).length }))
      .filter((item) => item.total > 0)
      .map(({ name, total }) => {
        const fill = el('span');
        fill.style.width = `${(total / records.length) * 100}%`;
        return el('div', { className: 'bar-row' },
          el('span', { textContent: name }),
          el('div', { className: 'progress' }, fill),
          el('strong', { textContent: total }));
      });
    $('#positionBreakdown').replaceChildren(
      ...(rows.length ? rows : [el('p', { className: 'muted', textContent: 'No data yet.' })]));
  }

  function createRow(record) {
    const cell = (label, ...content) => {
      const td = el('td', {}, el('div', {}, ...content));
      td.dataset.label = label;
      return td;
    };
    const statusSelect = el('select', { className: `status ${record.status}` },
      ...STATUSES.map((s) => new Option(s, s, false, s === record.status)));
    statusSelect.dataset.id = record.id;
    statusSelect.setAttribute('aria-label', `Status for ${record.fullName}, ${record.id}`);

    const actionButton = (action, text, style) => {
      const button = el('button', { type: 'button', className: `btn btn-sm ${style}`, textContent: text });
      button.dataset.action = action;
      button.dataset.id = record.id;
      button.setAttribute('aria-label', `${text} application ${record.id}`);
      return button;
    };

    return el('tr', {},
      cell('ID', el('strong', { textContent: record.id })),
      cell('Applicant', record.fullName, el('small', { textContent: record.email })),
      cell('Position', record.position),
      cell('Experience', record.experience),
      cell('Submitted', formatDateTime(record.submittedAt)),
      cell('Status', statusSelect),
      cell('Actions', el('div', { className: 'row-actions' },
        actionButton('view', 'View', 'btn-ghost'),
        actionButton('delete', 'Delete', 'btn-danger'))));
  }

  function renderTable() {
    const total = getRecords().length;
    const filtered = getFilteredRecords();
    $('#recordsBody').replaceChildren(...filtered.map(createRow));
    $('#tableWrap').hidden = filtered.length === 0;
    $('#emptyState').hidden = filtered.length > 0;
    $('#emptyTitle').textContent = total ? 'No matching records' : 'No applications yet';
    $('#emptyText').textContent = total
      ? 'Try a different search or clear the filters.'
      : 'Submitted applications will appear here.';
    $('#emptyAction').hidden = total > 0;
    $('#resultCount').textContent = `Showing ${filtered.length} of ${total} application(s)`;
    $('#exportBtn').disabled = filtered.length === 0;
  }

  function renderDashboard() {
    if (loadRecords() === null) toast('Saved application data could not be read.', 'error');
    renderStats(getRecords());
    renderTable();
  }

  /* ================= 8. Record actions ================= */
  function updateStatus(id, status) {
    if (!STATUSES.includes(status)) return;
    const records = getRecords();
    const record = records.find((r) => r.id === id);
    if (record) {
      record.status = status;
      if (saveRecords(records)) toast(`${record.fullName} marked ${status}.`, 'success');
    } else {
      toast('That record no longer exists.', 'error');
    }
    renderDashboard();
    // The row was rebuilt, so put keyboard focus back on its status control.
    const select = $(`select[data-id="${id}"]`);
    if (select) select.focus();
  }

  function askConfirm(title, text, okLabel, action) {
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = text;
    $('#confirmOk').textContent = okLabel;
    confirmAction = action;
    $('#confirmModal').showModal();
  }

  function deleteRecord(id) {
    const record = findRecord(id);
    if (!record) return renderDashboard();
    askConfirm('Delete application?',
      `This permanently removes ${record.fullName}'s application (${id}).`, 'Delete', () => {
        if (saveRecords(getRecords().filter((r) => r.id !== id))) toast('Application deleted.', 'success');
        renderDashboard();
      });
  }

  /** Builds the grouped detail view used by both the popup and the printout. */
  function buildSummary(r) {
    const sections = {
      'Application': [['Application ID', r.id], ['Submitted', formatDateTime(r.submittedAt)], ['Status', r.status]],
      'Personal Information': [['Full Name', r.fullName], ['Date of Birth', r.dob], ['Email', r.email],
        ['Mobile', r.mobile], ['Gender', r.gender], ['City', r.city], ['Address', r.address]],
      'Educational Details': [['Qualification', r.qualification], ['Specialization', r.specialization],
        ['Institution', r.institution], ['Passing Year', r.passingYear], [r.scoreType, r.score]],
      'Professional Details': [['Applying For', r.position], ['Experience', r.experience],
        ['Previous Company', r.company || 'Not applicable'], ['Expected Salary', `${formatMoney(r.salary)} per year`],
        ['Technical Skills', r.skills]],
      'Documents & Declaration': [['Resume (name only)', `${r.resumeName} (${formatSize(r.resumeSize)})`],
        ['Declaration', 'Confirmed by applicant']]
    };
    return Object.entries(sections).map(([title, items]) =>
      el('div', { className: 'detail-section' },
        el('h3', { textContent: title }),
        el('dl', { className: 'detail-list' },
          ...items.map(([label, text]) => el('div', {},
            el('dt', { textContent: label }),
            el('dd', { textContent: text }))))));
  }

  function showDetails(id) {
    const record = findRecord(id);
    if (!record) return renderDashboard();
    detailsId = id;
    $('#detailsBody').replaceChildren(...buildSummary(record));
    $('#detailsModal').showModal();
  }

  function printSummary(id) {
    const record = findRecord(id);
    if (!record) return toast('That record no longer exists.', 'error');
    $('#printArea').replaceChildren(
      el('h1', { textContent: 'ApplyFlow – Application Summary' }),
      ...buildSummary(record),
      el('div', { className: 'print-sign' },
        el('span', { textContent: 'Applicant signature: ____________' }),
        el('span', { textContent: 'Date: ____________' })));
    window.print();
  }

  /* ================= 9. CSV export ================= */
  function toCsvCell(input) {
    let text = String(input ?? '');
    // Stop spreadsheet apps from running user text as a formula (CSV injection).
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    const records = getFilteredRecords();
    if (!records.length) return toast('There are no records to export.', 'error');

    const lines = [
      CSV_COLUMNS.map(([title]) => toCsvCell(title)).join(','),
      ...records.map((r) => CSV_COLUMNS.map(([, key]) =>
        toCsvCell(key === 'submittedAt' ? formatDateTime(r[key]) : r[key])).join(','))
    ];
    // The BOM lets Excel detect UTF-8.
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = el('a', { href: url, download: `applications-${dateStamp(new Date())}.csv` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Exported ${records.length} record(s).`, 'success');
  }

  /* ================= 10. Navigation ================= */
  function setMenu(open) {
    $('#sidebar').classList.toggle('open', open);
    $('#backdrop').hidden = !open;
    $('#menuToggle').setAttribute('aria-expanded', String(open));
    $('#menuToggle').setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }

  function showView(view, target) {
    const wasHidden = $(`#view-${view}`).hidden;
    $$('.view').forEach((section) => { section.hidden = section.id !== `view-${view}`; });

    $$('.nav-link, .side-link').forEach((link) => {
      const active = link.dataset.view === view &&
        (link.classList.contains('nav-link') || view === 'apply' || link.dataset.target === (target || 'overview'));
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    if (view === 'dashboard') {
      renderDashboard();
      if (wasHidden) {
        clearTimeout(loadingTimer);
        $('#records').classList.add('loading');
        loadingTimer = setTimeout(() => $('#records').classList.remove('loading'), 400);
      }
    }

    setMenu(false);
    if (target === 'records') $('#records').scrollIntoView();
    else window.scrollTo({ top: 0 });
  }

  /* ================= 11. Events & start-up ================= */
  function fillSelect(selector, options) {
    $(selector).append(...options.map((option) => new Option(option, option)));
  }

  function bindEvents() {
    form.addEventListener('input', handleFieldChange);
    form.addEventListener('change', handleFieldChange);
    form.addEventListener('focusout', (event) => {
      const { name, type, value: current } = event.target;
      if (validators[name] && type !== 'file' && type !== 'checkbox' && current) validateField(name);
    });
    form.addEventListener('submit', handleSubmit);

    resetBtn.addEventListener('click', () => {
      askConfirm('Reset the form?', 'Everything you have typed will be cleared.', 'Reset', () => {
        clearForm();
        toast('Form has been reset.');
      });
    });

    $('#removeFile').addEventListener('click', () => {
      form.elements.resume.value = '';
      updateFilePreview();
      validateField('resume');
      updateProgress();
      form.elements.resume.focus();
    });

    // Navigation
    document.addEventListener('click', (event) => {
      const link = event.target.closest('[data-view]');
      if (link) showView(link.dataset.view, link.dataset.target);
    });
    $('#menuToggle').addEventListener('click', () => setMenu(!$('#sidebar').classList.contains('open')));
    $('#backdrop').addEventListener('click', () => setMenu(false));
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setMenu(false); });

    // Records table (event delegation)
    $('#recordsBody').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action]');
      if (!button) return;
      if (button.dataset.action === 'view') showDetails(button.dataset.id);
      else deleteRecord(button.dataset.id);
    });
    $('#recordsBody').addEventListener('change', (event) => {
      if (event.target.matches('select.status')) updateStatus(event.target.dataset.id, event.target.value);
    });

    // Search, filters, export
    $('#search').addEventListener('input', renderTable);
    ['#filterPosition', '#filterExperience', '#filterStatus'].forEach((selector) =>
      $(selector).addEventListener('change', renderTable));
    $('#clearFilters').addEventListener('click', () => {
      ['#search', '#filterPosition', '#filterExperience', '#filterStatus'].forEach((s) => { $(s).value = ''; });
      renderTable();
    });
    $('#exportBtn').addEventListener('click', exportCsv);

    // Modals
    $$('dialog').forEach((dialog) => {
      dialog.addEventListener('click', (event) => {
        if (event.target.closest('[data-close]')) dialog.close();
      });
    });
    $('#confirmOk').addEventListener('click', () => {
      const action = confirmAction;
      confirmAction = null;
      $('#confirmModal').close();
      if (action) action();
    });
    $('#detailsPrint').addEventListener('click', () => printSummary(detailsId));
    $('#successPrint').addEventListener('click', () => printSummary(lastSubmittedId));
    $('#successDashboard').addEventListener('click', () => {
      $('#successModal').close();
      showView('dashboard');
    });

    // Keep the dashboard in step with changes made in other tabs.
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY || event.key === null) renderDashboard();
    });
  }

  function init() {
    fillSelect('#position', POSITIONS);
    fillSelect('#experience', EXPERIENCE);
    fillSelect('#filterPosition', POSITIONS);
    fillSelect('#filterExperience', EXPERIENCE);
    fillSelect('#filterStatus', STATUSES);

    const today = new Date();
    form.elements.dob.max = `${today.getFullYear() - 18}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    form.elements.passingYear.max = today.getFullYear();

    bindEvents();
    clearForm(); // also discards values some browsers restore after a reload
    showView('apply');
  }

  init();
})();