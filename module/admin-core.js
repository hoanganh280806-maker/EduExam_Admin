const firebaseConfig = {
    apiKey: "AIzaSyDq0UKWmWIvTU7VWXRAo9P9fWAjehSjUrY",
    authDomain: "eduexam-3d389.firebaseapp.com",
    databaseURL: "https://eduexam-3d389-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "eduexam-3d389",
    storageBucket: "eduexam-3d389.firebasestorage.app",
    messagingSenderId: "567333407907",
    appId: "1:567333407907:web:d168626e28b62857474316",
    measurementId: "G-ZHP5VB5XFH"
};

if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const rtdb = firebase.database();

const ADMIN_AUTH_SESSION_KEY = 'eduexam_admin_auth_v1';
const ADMIN_SESSION_ID_KEY = 'eduexam_admin_session_id_v1';
const SESSION_STALE_TIMEOUT_MS = 25000;
const STUDENT_ONLINE_WINDOW_MS = 10000;

const AdminState = {
    currentAdminSession: null,
    currentAdminSessionId: null,
    currentAdminTab: 'upload',
    adminHeartbeatTimer: null,
    scheduleBadgeTimer: null,
    studentLiveStatusTimer: null,
    realtimeListenersAttached: false,
    serverTimeOffsetMs: 0,

    adminsMap: {},
    studentsMap: {},
    studentHeartbeatsMap: {},
    examsMap: {},
    submissionsMap: {},
    videosMap: {},

    cachedExams: [],
    cachedSubmissions: [],
    cachedVideos: [],

    draftPages: [],
    draftPreviewPageIdx: 0,
    draftQuestions: [],
    draftOcrText: '',
    isOcrScanning: false,

    selectedStudentGroupKey: null,
    selectedReviewSubmissionId: null,
    editingScheduleExamId: null,

    editingPublishedExamId: null,
    editingExamTitle: '',
    editingExamDuration: 45,
    editingExamQuestions: [],

    openMultiSelectKey: null,
    multiSelectState: {
        draft: {
            grades: ['Lớp 6'], subjects: ['Toán'], modes: ['Đề thi'], difficulties: ['Nhận biết'],
            hsaElectives: ['Tiếng Anh'], hsaSciences: ['Vật lý'],
            pending: { grades: [], subjects: [], modes: [], difficulties: [], hsaElectives: [], hsaSciences: [] }
        },
        video: {
            grades: ['Lớp 6'], subjects: ['Toán'], modes: ['Đề thi'], difficulties: ['Nhận biết'],
            hsaElectives: ['Tiếng Anh'], hsaSciences: ['Vật lý'],
            pending: { grades: [], subjects: [], modes: [], difficulties: [], hsaElectives: [], hsaSciences: [] }
        }
    }
};

const GRADE_OPTIONS_GROUPED = [
    {
        group: 'THCS (Lớp 6 - 9)',
        items: [
            { value: 'Lớp 6', label: 'THCS — Lớp 6', level: 'THCS' },
            { value: 'Lớp 7', label: 'THCS — Lớp 7', level: 'THCS' },
            { value: 'Lớp 8', label: 'THCS — Lớp 8', level: 'THCS' },
            { value: 'Lớp 9', label: 'THCS — Lớp 9', level: 'THCS' }
        ]
    },
    {
        group: 'THPT (Lớp 10 - 12)',
        items: [
            { value: 'Lớp 10', label: 'THPT — Lớp 10', level: 'THPT' },
            { value: 'Lớp 11', label: 'THPT — Lớp 11', level: 'THPT' },
            { value: 'Lớp 12', label: 'THPT — Lớp 12', level: 'THPT' }
        ]
    },
    {
        group: 'Mục ôn thi chuyên biệt',
        items: [
            { value: 'Ôn thi vào 10', label: 'Ôn thi vào 10', level: 'Ôn thi vào 10' },
            { value: 'Ôn thi THPT Quốc Gia', label: 'Ôn thi THPT Quốc Gia', level: 'Ôn thi THPT Quốc Gia' },
            { value: 'Ôn thi ĐGNL - HSA', label: 'Ôn thi ĐGNL - HSA', level: 'Ôn thi ĐGNL - HSA' },
            { value: 'Ôn thi ĐGTD – TSA', label: 'Ôn thi ĐGTD – TSA', level: 'Ôn thi ĐGTD – TSA' }
        ]
    }
];

const HSA_SUBJECTS = [
    'Tư duy định lượng (Toán học & Xử lý số liệu)',
    'Tư duy định tính (Văn học – Ngôn ngữ)',
    'Khoa học hoặc Tiếng Anh (Tự chọn)'
];
const TSA_SUBJECTS = ['Tư duy Toán học', 'Tư duy Đọc hiểu', 'Tư duy Khoa học'];
const MODE_OPTIONS = ['Đề thi', 'Luyện tập'];
const DIFFICULTY_OPTIONS = ['Nhận biết', 'Thông hiểu', 'Vận dụng', 'Vận dụng cao', 'Tổng hợp'];
const HSA_ELECTIVE_OPTIONS = ['Tiếng Anh', 'Khoa học'];
const HSA_SCIENCE_OPTIONS = ['Vật lý', 'Hóa học', 'Sinh học', 'Lịch sử', 'Địa lý'];

function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function getEstimatedServerNow() {
    return Date.now() + AdminState.serverTimeOffsetMs;
}

function formatDetailedDateTime(ts) {
    const num = Number(ts);
    if (!num || isNaN(num) || num <= 0) return '';
    const d = new Date(num);
    if (isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} - ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function encodeAccountKey(username) {
    return encodeURIComponent(String(username || '').trim().toLowerCase()).replace(/\./g, '%2E');
}

function encodeStudentKey(adminPrivateId, username) {
    return `${encodeAccountKey(String(adminPrivateId || '').trim().toUpperCase())}__${encodeAccountKey(username)}`;
}

function generateSessionId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'adm_sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
}

function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    const colors = {
        success: 'bg-emerald-600 text-white border-emerald-700',
        error: 'bg-rose-600 text-white border-rose-700',
        warning: 'bg-amber-500 text-white border-amber-600',
        info: 'bg-slate-800 text-white border-slate-900'
    };
    toast.className = `pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium fade-in ${colors[type] || colors.info}`;
    toast.innerHTML = `<span class="flex-1">${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.25s ease';
        setTimeout(() => toast.remove(), 250);
    }, 3500);
}

function showCustomConfirm(title, message, onConfirm) {
    const modal = document.getElementById('confirm-modal');
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-message').textContent = message;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    const cleanup = () => {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
    };
    document.getElementById('modal-cancel-btn').onclick = cleanup;
    document.getElementById('modal-confirm-btn').onclick = () => {
        cleanup();
        onConfirm();
    };
}

function getSubjectsForGradeAndLevel(gradeVal) {
    if (gradeVal === 'Ôn thi ĐGNL - HSA') return HSA_SUBJECTS;
    if (gradeVal === 'Ôn thi ĐGTD – TSA') return TSA_SUBJECTS;
    if (gradeVal === 'Lớp 6' || gradeVal === 'Lớp 7') return ['Toán', 'Lí', 'Tiếng Anh', 'Ngữ văn', 'Ngoại ngữ', 'Lịch sử', 'Địa lí', 'Tin học'];
    if (gradeVal === 'Lớp 8' || gradeVal === 'Lớp 9') return ['Toán', 'Lí', 'Hóa', 'Tiếng Anh', 'Ngữ văn', 'Ngoại ngữ', 'Lịch sử', 'Địa lí', 'Tin học'];
    if (gradeVal === 'Ôn thi vào 10') return ['Toán', 'Tiếng Anh', 'Ngữ văn', 'Ngoại ngữ', 'Lịch sử', 'Địa lí', 'Tin học'];
    if (['Lớp 10', 'Lớp 11', 'Lớp 12', 'Ôn thi THPT Quốc Gia'].includes(gradeVal)) {
        return ['Toán', 'Lí', 'Hóa', 'Tiếng Anh', 'Lịch sử và địa lí', 'Địa lí', 'Ngữ văn'];
    }
    return ['Toán', 'Lí', 'Tiếng Anh'];
}

function getUnionSubjectsForGrades(gradesArr) {
    const list = Array.isArray(gradesArr) && gradesArr.length > 0 ? gradesArr : ['Lớp 6'];
    const seen = new Set();
    const merged = [];
    for (const g of list) {
        for (const s of getSubjectsForGradeAndLevel(g)) {
            if (!seen.has(s)) { seen.add(s); merged.push(s); }
        }
    }
    return merged.length > 0 ? merged : ['Toán'];
}

function isSpecializedExamTrack(gradeVal) {
    return gradeVal === 'Ôn thi ĐGNL - HSA' || gradeVal === 'Ôn thi ĐGTD – TSA';
}

function getGradeLevelGroup(gradeVal) {
    if (['Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9'].includes(gradeVal)) return 'THCS';
    if (['Lớp 10', 'Lớp 11', 'Lớp 12'].includes(gradeVal)) return 'THPT';
    return gradeVal || 'THCS';
}

function closeAllMultiSelectMenus() {
    document.querySelectorAll('[id^="ms-menu-"]').forEach(el => el.classList.add('hidden'));
    AdminState.openMultiSelectKey = null;
}

document.addEventListener('click', (e) => {
    if (!AdminState.openMultiSelectKey) return;
    if (!e.target.closest('.ms-dropdown-root')) closeAllMultiSelectMenus();
});

function getPendingArray(scope, field) {
    const st = AdminState.multiSelectState[scope];
    if (!st.pending[field]) st.pending[field] = [...(st[field] || [])];
    return st.pending[field];
}

function syncPendingFromApplied(scope, field) {
    const st = AdminState.multiSelectState[scope];
    st.pending[field] = Array.isArray(st[field]) ? [...st[field]] : [];
}

function formatMultiTriggerSummary(selectedArr, placeholderText) {
    const arr = Array.isArray(selectedArr) ? selectedArr.filter(Boolean) : [];
    return arr.length === 0 ? placeholderText : arr.join(', ');
}

function renderMultiSelectMenuHtml(optionsList, pendingArr, appliedArr, scope, field, grouped = false) {
    const pendingSet = new Set(pendingArr || []);
    const appliedSet = new Set(appliedArr || []);
    let html = '';
    const renderRow = (val, labelText) => {
        const isPendingChecked = pendingSet.has(val);
        const isApplied = appliedSet.has(val);
        return `
            <div onclick="event.stopPropagation()" class="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg text-xs transition ${isApplied ? 'bg-emerald-50/80 text-slate-900' : (isPendingChecked ? 'bg-indigo-50/70 text-indigo-900' : 'hover:bg-slate-100 text-slate-700')}">
                <label class="flex items-center gap-2 cursor-pointer min-w-0 flex-1 ${isApplied ? 'font-bold' : 'font-medium'}">
                    <input type="checkbox" ${isPendingChecked ? 'checked' : ''} onchange="stageMultiValueInState('${scope}', '${field}', '${escapeHtml(val)}', this.checked)" class="w-3.5 h-3.5 accent-indigo-600 rounded shrink-0">
                    <span class="truncate">${escapeHtml(labelText)}</span>
                </label>
                <div class="flex items-center gap-1 shrink-0">
                    <button type="button" onclick="applySingleOption('${scope}', '${field}', '${escapeHtml(val)}')" class="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold">Áp dụng</button>
                    ${isApplied ? `<button type="button" onclick="unapplySingleOption('${scope}', '${field}', '${escapeHtml(val)}')" class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">Hủy</button>` : ''}
                </div>
            </div>
        `;
    };
    if (grouped) {
        for (const grp of optionsList) {
            html += `<div class="px-2.5 py-1 text-[10px] font-extrabold uppercase text-slate-400">${escapeHtml(grp.group)}</div>`;
            for (const item of grp.items) html += renderRow(item.value, item.label);
        }
    } else {
        for (const val of optionsList) html += renderRow(val, val);
    }
    html += `
        <div onclick="event.stopPropagation()" class="mt-1.5 pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1.5 px-1">
            <button type="button" onclick="unapplyAllField('${scope}', '${field}')" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">Hủy áp dụng</button>
            <button type="button" onclick="applyPendingField('${scope}', '${field}', true)" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">Áp dụng lựa chọn</button>
        </div>
    `;
    return html;
}

function toggleMultiSelectMenu(msKey, event) {
    if (event) event.stopPropagation();
    const targetMenu = document.getElementById(`ms-menu-${msKey}`);
    if (!targetMenu) return;
    const willOpen = targetMenu.classList.contains('hidden');
    closeAllMultiSelectMenus();
    if (willOpen) {
        const [scope, ...rest] = msKey.split('-');
        const fieldMap = { grade: 'grades', subject: 'subjects', mode: 'modes', difficulty: 'difficulties', 'hsa-elective': 'hsaElectives', 'hsa-science': 'hsaSciences' };
        const field = fieldMap[rest.join('-')];
        if (scope && field) {
            syncPendingFromApplied(scope, field);
            if (scope === 'draft' && window.UploadExamModule) UploadExamModule.updateUi();
            if (scope === 'video' && window.AddVideoModule) AddVideoModule.updateUi();
        }
        targetMenu.classList.remove('hidden');
        AdminState.openMultiSelectKey = msKey;
    }
}

function stageMultiValueInState(scope, field, value, checked) {
    const pend = getPendingArray(scope, field);
    const idx = pend.indexOf(value);
    if (checked && idx === -1) pend.push(value);
    else if (!checked && idx !== -1) pend.splice(idx, 1);
    if (scope === 'draft' && window.UploadExamModule) UploadExamModule.updateUi();
    if (scope === 'video' && window.AddVideoModule) AddVideoModule.updateUi();
}

function applySingleOption(scope, field, value) {
    const st = AdminState.multiSelectState[scope];
    if (!st[field].includes(value)) st[field].push(value);
    st.pending[field] = [...st[field]];
    if (scope === 'draft' && window.UploadExamModule) {
        if (field === 'grades') UploadExamModule.syncSubjects();
        UploadExamModule.updateUi();
    } else if (scope === 'video' && window.AddVideoModule) {
        if (field === 'grades') AddVideoModule.syncSubjects();
        AddVideoModule.updateUi();
    }
}

function unapplySingleOption(scope, field, value) {
    const st = AdminState.multiSelectState[scope];
    st[field] = st[field].filter(x => x !== value);
    st.pending[field] = st.pending[field].filter(x => x !== value);
    if (scope === 'draft' && window.UploadExamModule) {
        if (field === 'grades') UploadExamModule.syncSubjects();
        UploadExamModule.updateUi();
    } else if (scope === 'video' && window.AddVideoModule) {
        if (field === 'grades') AddVideoModule.syncSubjects();
        AddVideoModule.updateUi();
    }
}

function applyPendingField(scope, field, closeAfter = false) {
    const st = AdminState.multiSelectState[scope];
    st[field] = [...getPendingArray(scope, field)];
    if (scope === 'draft' && window.UploadExamModule) {
        if (field === 'grades') UploadExamModule.syncSubjects();
        UploadExamModule.updateUi();
    } else if (scope === 'video' && window.AddVideoModule) {
        if (field === 'grades') AddVideoModule.syncSubjects();
        AddVideoModule.updateUi();
    }
    if (closeAfter) closeAllMultiSelectMenus();
}

function unapplyAllField(scope, field) {
    const st = AdminState.multiSelectState[scope];
    st[field] = [];
    st.pending[field] = [];
    if (scope === 'draft' && window.UploadExamModule) {
        if (field === 'grades') UploadExamModule.syncSubjects();
        UploadExamModule.updateUi();
    } else if (scope === 'video' && window.AddVideoModule) {
        if (field === 'grades') AddVideoModule.syncSubjects();
        AddVideoModule.updateUi();
    }
}

function buildCategoryPayloadFromMultiState(st) {
    const grades = (st.grades || []).filter(Boolean);
    const rawSubjects = (st.subjects || []).filter(Boolean);
    const modes = (st.modes || []).filter(Boolean);
    const difficulties = (st.difficulties || []).filter(Boolean);
    const hsaElectives = (st.hsaElectives || []).filter(Boolean);
    const hsaSciences = (st.hsaSciences || []).filter(Boolean);
    const primaryGrade = grades[0] || '';
    const levelGroup = primaryGrade ? getGradeLevelGroup(primaryGrade) : '';
    const allSpecialized = grades.length > 0 && grades.every(g => isSpecializedExamTrack(g));
    const hasHsa = grades.includes('Ôn thi ĐGNL - HSA');

    const expandedSubjects = [];
    for (const s of rawSubjects) {
        if (hasHsa && s === 'Khoa học hoặc Tiếng Anh (Tự chọn)' && hsaElectives.length > 0) {
            for (const el of hsaElectives) {
                if (el === 'Khoa học' && hsaSciences.length > 0) {
                    for (const sc of hsaSciences) {
                        const label = `Khoa học (${sc})`;
                        if (!expandedSubjects.includes(label)) expandedSubjects.push(label);
                    }
                } else if (!expandedSubjects.includes(el)) {
                    expandedSubjects.push(el);
                }
            }
        } else if (!expandedSubjects.includes(s)) {
            expandedSubjects.push(s);
        }
    }

    const finalModes = allSpecialized ? [] : modes;
    const showDiff = !allSpecialized && (finalModes.includes('Đề thi') || finalModes.includes('Luyện tập') || finalModes.length === 0);
    const finalDifficulties = showDiff ? difficulties : [];

    return {
        levelGroup,
        grade: grades.join(', '),
        subject: expandedSubjects.join(', '),
        examMode: finalModes.join(', '),
        difficulty: finalDifficulties.join(', '),
        hsaElectiveGroup: hasHsa ? hsaElectives.join(', ') : '',
        hsaScienceSubject: hasHsa && hsaElectives.includes('Khoa học') ? hsaSciences.join(', ') : '',
        grades, subjects: expandedSubjects, examModes: finalModes, difficulties: finalDifficulties,
        hsaElectiveGroups: hasHsa ? hsaElectives : [],
        hsaScienceSubjects: hasHsa && hsaElectives.includes('Khoa học') ? hsaSciences : []
    };
}

function formatCategoryBadgeText(item) {
    const parts = [];
    const gradesList = Array.isArray(item?.grades) && item.grades.length > 0
        ? item.grades
        : String(item?.grade || '').split(',').map(s => s.trim()).filter(Boolean);
    if (gradesList.length === 1 && item?.levelGroup && gradesList[0] !== item.levelGroup) {
        parts.push(`${item.levelGroup} - ${gradesList[0]}`);
    } else if (item?.grade || item?.levelGroup) {
        parts.push(item.grade || item.levelGroup);
    }
    if (item?.subject) parts.push(item.subject);
    if (item?.examMode) parts.push(item.examMode);
    if (item?.difficulty) parts.push(item.difficulty);
    return parts.join(' • ');
}

function sortQuestionsByNumberAsc(list) {
    return (Array.isArray(list) ? list : [])
        .map((q, origIdx) => ({ q, origIdx }))
        .sort((a, b) => (parseInt(a.q?.number, 10) || 999999) - (parseInt(b.q?.number, 10) || 999999) || a.origIdx - b.origIdx)
        .map(x => x.q);
}

function getSmallestMissingQuestionNumber(list, excludeIndex = -1) {
    const used = new Set();
    (list || []).forEach((q, i) => {
        if (i !== excludeIndex) {
            const n = parseInt(q?.number, 10);
            if (!isNaN(n) && n >= 1) used.add(n);
        }
    });
    let c = 1;
    while (used.has(c)) c++;
    return c;
}

function reindexTfStatements(statements) {
    return (statements || []).map((st, idx) => {
        const key = idx < 26 ? String.fromCharCode(97 + idx) : `y${idx + 1}`;
        return { key, label: `Ý ${key})`, text: st?.text || '', correctAnswer: st?.correctAnswer === 'Sai' ? 'Sai' : 'Đúng', defaultNote: st?.defaultNote || '' };
    });
}

function normalizeQuestionItem(q, fallbackNumber) {
    const type = q?.type === 'tf' ? 'tf' : (q?.type === 'short' ? 'short' : 'mcq');
    if (type === 'tf') {
        const statements = reindexTfStatements(q.statements || []);
        return { number: q?.number || fallbackNumber, type: 'tf', correctAnswer: statements[0]?.correctAnswer || q?.correctAnswer || '', statements, defaultNote: q?.defaultNote || '' };
    }
    if (type === 'short') {
        return { number: q?.number || fallbackNumber, type: 'short', correctAnswer: q?.correctAnswer || '', statements: [], defaultNote: q?.defaultNote || '' };
    }
    return { number: q?.number || fallbackNumber, type: 'mcq', correctAnswer: ['A', 'B', 'C', 'D'].includes(q?.correctAnswer) ? q.correctAnswer : 'A', statements: [], defaultNote: q?.defaultNote || '' };
}

function switchAdminTab(tab) {
    closeAllMultiSelectMenus();
    AdminState.currentAdminTab = tab;
    if (AdminState.currentAdminSession?.user && !AdminState.currentAdminSession.disabled && AdminState.currentAdminSessionId) {
        writeHeartbeatOnce(AdminState.currentAdminSession.user, true);
    }
    ['upload', 'videos', 'video-bank', 'manage', 'submissions', 'students'].forEach(t => {
        const sec = document.getElementById(`tab-${t}`);
        const btn = document.getElementById(`tab-btn-${t}`);
        if (!sec || !btn) return;
        const active = t === tab;
        sec.classList.toggle('hidden', !active);
        btn.className = active
            ? 'px-2.5 py-1.5 rounded-lg font-semibold bg-white text-indigo-700 shadow-xs transition flex items-center gap-1.5 whitespace-nowrap shrink-0'
            : 'px-2.5 py-1.5 rounded-lg font-medium text-slate-600 hover:text-slate-900 transition flex items-center gap-1.5 whitespace-nowrap shrink-0';
    });
    refreshFilteredAdminCollections();
}

function refreshFilteredAdminCollections() {
    const myPid = String(AdminState.currentAdminSession?.privateId || '').toUpperCase();
    AdminState.cachedExams = Object.values(AdminState.examsMap || {}).filter(e => e && String(e.adminPrivateId || '').toUpperCase() === myPid).sort((a, b) => (b.createdAtTs || 0) - (a.createdAtTs || 0));
    AdminState.cachedSubmissions = Object.values(AdminState.submissionsMap || {}).filter(s => s && String(s.adminPrivateId || '').toUpperCase() === myPid).sort((a, b) => (b.submittedAtTs || 0) - (a.submittedAtTs || 0));
    AdminState.cachedVideos = Object.values(AdminState.videosMap || {}).filter(v => v && String(v.adminPrivateId || '').toUpperCase() === myPid).sort((a, b) => (b.createdAtTs || 0) - (a.createdAtTs || 0));

    document.getElementById('badge-exams-count').textContent = AdminState.cachedExams.length;
    document.getElementById('badge-subs-count').textContent = AdminState.cachedSubmissions.length;
    const vidBadge = document.getElementById('badge-videos-count');
    if (vidBadge) vidBadge.textContent = AdminState.cachedVideos.length;
    const inlineBadge = document.getElementById('btn-inline-video-bank-count');
    if (inlineBadge) inlineBadge.textContent = AdminState.cachedVideos.length;

    window.SubmissionsModule?.syncExamFilterOptions();
    window.ExamBankModule?.renderGrid();
    window.VideoBankModule?.renderGrid();
    window.SubmissionsModule?.renderPanel();
    window.StudentAccountsModule?.renderList();

    if (AdminState.selectedReviewSubmissionId && window.SubmissionsModule) {
        if (AdminState.cachedSubmissions.some(s => s.id === AdminState.selectedReviewSubmissionId)) {
            window.SubmissionsModule.openReview(AdminState.selectedReviewSubmissionId, true);
        } else {
            AdminState.selectedReviewSubmissionId = null;
            document.getElementById('submission-review-panel').classList.add('hidden');
            document.getElementById('submission-review-placeholder').classList.remove('hidden');
        }
    }
}

function refreshAllAdminData() { refreshFilteredAdminCollections(); }

async function acquireAdminSessionForNewLogin(username) {
    const key = encodeAccountKey(username);
    const sessRef = rtdb.ref(`activeSessions/admins/${key}`);
    const newSessId = generateSessionId();
    const res = await sessRef.transaction((existing) => {
        const now = getEstimatedServerNow();
        if (existing && existing.sessionId && existing.sessionId !== newSessId && (now - (Number(existing.updatedAt) || 0) < SESSION_STALE_TIMEOUT_MS)) return;
        return { sessionId: newSessId, user: username, updatedAt: firebase.database.ServerValue.TIMESTAMP };
    });
    if (!res.committed || res.snapshot.val()?.sessionId !== newSessId) return false;
    AdminState.currentAdminSessionId = newSessId;
    localStorage.setItem(ADMIN_SESSION_ID_KEY, newSessId);
    await sessRef.onDisconnect().remove();
    return true;
}

async function resumeAdminSessionIfOwned(username, savedSessId) {
    const key = encodeAccountKey(username);
    const sessRef = rtdb.ref(`activeSessions/admins/${key}`);
    const res = await sessRef.transaction((existing) => {
        const now = getEstimatedServerNow();
        if (existing && existing.sessionId === savedSessId) return { ...existing, updatedAt: firebase.database.ServerValue.TIMESTAMP };
        if (!existing || !existing.sessionId || (now - (Number(existing.updatedAt) || 0) >= SESSION_STALE_TIMEOUT_MS)) {
            return { sessionId: savedSessId, user: username, updatedAt: firebase.database.ServerValue.TIMESTAMP };
        }
    });
    if (!res.committed || res.snapshot.val()?.sessionId !== savedSessId) return false;
    AdminState.currentAdminSessionId = savedSessId;
    localStorage.setItem(ADMIN_SESSION_ID_KEY, savedSessId);
    await sessRef.onDisconnect().remove();
    return true;
}

async function releaseAdminSessionIfOwner(username) {
    const sessId = AdminState.currentAdminSessionId || localStorage.getItem(ADMIN_SESSION_ID_KEY);
    AdminState.currentAdminSessionId = null;
    localStorage.removeItem(ADMIN_SESSION_ID_KEY);
    if (!username || !sessId) return;
    const sessRef = rtdb.ref(`activeSessions/admins/${encodeAccountKey(username)}`);
    try {
        await sessRef.onDisconnect().cancel();
        await sessRef.transaction((existing) => existing && existing.sessionId === sessId ? null : undefined);
    } catch (_) {}
}

async function writeHeartbeatOnce(username, online) {
    if (!username) return;
    const key = encodeAccountKey(username);
    const hbRef = rtdb.ref(`adminHeartbeats/${key}`);
    try {
        if (online && AdminState.currentAdminSessionId) {
            await hbRef.onDisconnect().update({ status: 'offline', lastSeen: firebase.database.ServerValue.TIMESTAMP });
            await hbRef.set({ user: username, status: 'online', activeTab: AdminState.currentAdminTab, lastSeen: firebase.database.ServerValue.TIMESTAMP });
        } else {
            await hbRef.onDisconnect().cancel();
            await hbRef.set({ user: username, status: 'offline', activeTab: AdminState.currentAdminTab, lastSeen: firebase.database.ServerValue.TIMESTAMP });
        }
    } catch (_) {}
}

function startAdminHeartbeat(username) {
    stopAdminHeartbeat();
    writeHeartbeatOnce(username, true);
    AdminState.adminHeartbeatTimer = setInterval(() => {
        if (AdminState.currentAdminSession?.user && AdminState.currentAdminSessionId) writeHeartbeatOnce(AdminState.currentAdminSession.user, true);
    }, 3000);
}

function stopAdminHeartbeat() {
    if (AdminState.adminHeartbeatTimer) clearInterval(AdminState.adminHeartbeatTimer);
    AdminState.adminHeartbeatTimer = null;
}

function applyAdminAuthState(isLoggedIn) {
    document.getElementById('admin-login-screen').classList.toggle('hidden', isLoggedIn);
    document.getElementById('admin-main-content').classList.toggle('hidden', !isLoggedIn);
}

function applyAdminSessionUI(sessionObj) {
    AdminState.currentAdminSession = sessionObj;
    const badge = document.getElementById('header-admin-private-id-badge');
    const formLbl = document.getElementById('form-admin-pid-label');
    if (badge) badge.textContent = `ID: ${sessionObj.privateId}`;
    if (formLbl) formLbl.textContent = sessionObj.privateId;
}

function openChangePasswordModal() {
    document.getElementById('pwd-modal-title').textContent = 'Đổi mật khẩu Admin';
    document.getElementById('change-pwd-form').classList.remove('hidden');
    document.getElementById('forgot-pwd-form').classList.add('hidden');
    const m = document.getElementById('admin-password-modal');
    m.classList.remove('hidden'); m.classList.add('flex');
}

function openForgotPasswordModal() {
    document.getElementById('pwd-modal-title').textContent = 'Quên mật khẩu Admin';
    document.getElementById('forgot-pwd-form').classList.remove('hidden');
    document.getElementById('change-pwd-form').classList.add('hidden');
    const m = document.getElementById('admin-password-modal');
    m.classList.remove('hidden'); m.classList.add('flex');
}

function closePasswordModal() {
    const m = document.getElementById('admin-password-modal');
    m.classList.add('hidden'); m.classList.remove('flex');
}

async function handleChangeAdminPassword(e) {
    e.preventDefault();
    const curPwd = document.getElementById('current-admin-pwd-input').value;
    const newPwd = document.getElementById('new-admin-pwd-input').value;
    const target = Object.values(AdminState.adminsMap || {}).find(a => a && String(a.user).toLowerCase() === String(AdminState.currentAdminSession?.user || '').toLowerCase());
    if (!target || target.pass !== curPwd) return showToast('Mật khẩu hiện tại không đúng!', 'error');
    await rtdb.ref(`admins/${encodeAccountKey(target.user)}/pass`).set(newPwd);
    closePasswordModal();
    showToast('Đã đổi mật khẩu Admin thành công!', 'success');
}

async function handleResetForgotAdminPassword(e) {
    e.preventDefault();
    const u = document.getElementById('forgot-admin-user-input').value.trim();
    const pid = document.getElementById('forgot-admin-pid-input').value.trim().toUpperCase();
    const pin = document.getElementById('forgot-admin-pin-input').value.trim();
    const newPwd = document.getElementById('forgot-admin-new-pwd-input').value;
    const target = Object.values(AdminState.adminsMap || {}).find(a => a && String(a.user).toLowerCase() === u.toLowerCase() && String(a.privateId).toUpperCase() === pid);
    if (!target) return showToast('Không tìm thấy tài khoản Admin khớp với ID Private này!', 'error');
    if (target.recoveryPin && String(target.recoveryPin).trim() !== pin) return showToast('Mã PIN khôi phục không đúng!', 'error');
    await rtdb.ref(`admins/${encodeAccountKey(target.user)}/pass`).set(newPwd);
    closePasswordModal();
    showToast('Đã đặt lại mật khẩu mới!', 'success');
}

async function handleAdminLogin(e) {
    e.preventDefault();
    const u = document.getElementById('admin-username-input').value.trim();
    const p = document.getElementById('admin-password-input').value;
    const errEl = document.getElementById('admin-login-error');
    const matched = Object.values(AdminState.adminsMap || {}).find(a => a && String(a.user).toLowerCase() === u.toLowerCase() && a.pass === p);
    if (!matched || matched.disabled) {
        errEl.textContent = matched?.disabled ? 'Tài khoản đã bị vô hiệu hóa!' : 'Sai tài khoản hoặc mật khẩu!';
        errEl.classList.remove('hidden');
        return;
    }
    const allowed = await acquireAdminSessionForNewLogin(matched.user);
    if (!allowed) {
        errEl.textContent = 'Tài khoản đang đăng nhập trên thiết bị khác!';
        errEl.classList.remove('hidden');
        return;
    }
    errEl.classList.add('hidden');
    const sessionData = { user: matched.user, displayName: matched.displayName, privateId: String(matched.privateId).toUpperCase(), disabled: false };
    localStorage.setItem(ADMIN_AUTH_SESSION_KEY, JSON.stringify(sessionData));
    applyAdminSessionUI(sessionData);
    applyAdminAuthState(true);
    startAdminHeartbeat(sessionData.user);
    refreshFilteredAdminCollections();
}

async function handleAdminLogout(skipCloudWrite = false) {
    const u = AdminState.currentAdminSession?.user;
    if (u && !skipCloudWrite) await writeHeartbeatOnce(u, false);
    await releaseAdminSessionIfOwner(u);
    stopAdminHeartbeat();
    localStorage.removeItem(ADMIN_AUTH_SESSION_KEY);
    AdminState.currentAdminSession = null;
    applyAdminAuthState(false);
}

function attachAdminRealtimeListeners() {
    if (AdminState.realtimeListenersAttached) return;
    AdminState.realtimeListenersAttached = true;
    rtdb.ref('.info/serverTimeOffset').on('value', s => { AdminState.serverTimeOffsetMs = Number(s.val()) || 0; });
    rtdb.ref('.info/connected').on('value', s => {
        const badge = document.getElementById('admin-rtdb-status-badge');
        if (badge) badge.textContent = s.val() ? 'Realtime Online' : 'Đang kết nối...';
    });
    rtdb.ref('admins').on('value', s => { AdminState.adminsMap = s.val() || {}; refreshFilteredAdminCollections(); });
    rtdb.ref('students').on('value', s => { AdminState.studentsMap = s.val() || {}; window.StudentAccountsModule?.renderList(); });
    rtdb.ref('studentHeartbeats').on('value', s => { AdminState.studentHeartbeatsMap = s.val() || {}; window.StudentAccountsModule?.renderList(); });
    rtdb.ref('exams').on('value', s => { AdminState.examsMap = s.val() || {}; refreshFilteredAdminCollections(); });
    rtdb.ref('submissions').on('value', s => { AdminState.submissionsMap = s.val() || {}; refreshFilteredAdminCollections(); });
    rtdb.ref('videos').on('value', s => { AdminState.videosMap = s.val() || {}; refreshFilteredAdminCollections(); });
}

document.addEventListener('DOMContentLoaded', async () => {
    lucide.createIcons();
    ['grades', 'subjects', 'modes', 'difficulties', 'hsaElectives', 'hsaSciences'].forEach(f => {
        syncPendingFromApplied('draft', f);
        syncPendingFromApplied('video', f);
    });
    window.UploadExamModule?.init();
    window.AddVideoModule?.init();
    attachAdminRealtimeListeners();

    const raw = localStorage.getItem(ADMIN_AUTH_SESSION_KEY);
    const savedSessId = localStorage.getItem(ADMIN_SESSION_ID_KEY);
    if (raw && savedSessId) {
        const parsed = JSON.parse(raw);
        if (parsed?.user && await resumeAdminSessionIfOwned(parsed.user, savedSessId)) {
            applyAdminSessionUI(parsed);
            applyAdminAuthState(true);
            startAdminHeartbeat(parsed.user);
            refreshFilteredAdminCollections();
        }
    }

    AdminState.scheduleBadgeTimer = setInterval(() => {
        if (AdminState.currentAdminTab === 'manage' && AdminState.cachedExams.length > 0) window.ExamBankModule?.renderGrid();
    }, 5000);
    AdminState.studentLiveStatusTimer = setInterval(() => {
        if (AdminState.currentAdminSession?.user && AdminState.currentAdminTab === 'students') window.StudentAccountsModule?.renderList();
    }, 1000);
});

window.addEventListener('beforeunload', () => {
    if (AdminState.currentAdminSession?.user && AdminState.currentAdminSessionId) {
        writeHeartbeatOnce(AdminState.currentAdminSession.user, false);
        releaseAdminSessionIfOwner(AdminState.currentAdminSession.user);
    }
});