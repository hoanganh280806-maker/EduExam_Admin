const UploadExamModule = {
    init() {
        this.initDefaultDraftQuestions(10);
        this.toggleScheduleInputs('draft');
        this.renderPreviewPage();
        this.updateUi();
    },

    syncSubjects() {
        const st = AdminState.multiSelectState.draft;
        const avail = new Set(getUnionSubjectsForGrades(st.grades));
        st.subjects = (st.subjects || []).filter(s => avail.has(s));
    },

    toggleSpecialTrack(trackName) {
        const st = AdminState.multiSelectState.draft;
        const idx = st.grades.indexOf(trackName);
        if (idx === -1) st.grades.push(trackName);
        else st.grades.splice(idx, 1);
        this.syncSubjects();
        this.updateUi();
    },

    updateUi() {
        const st = AdminState.multiSelectState.draft;
        const availSubjects = getUnionSubjectsForGrades(st.grades);
        const setHtml = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
        setHtml('ms-menu-draft-grade', renderMultiSelectMenuHtml(GRADE_OPTIONS_GROUPED, getPendingArray('draft', 'grades'), st.grades, 'draft', 'grades', true));
        setHtml('ms-menu-draft-subject', renderMultiSelectMenuHtml(availSubjects, getPendingArray('draft', 'subjects'), st.subjects, 'draft', 'subjects'));
        setHtml('ms-menu-draft-mode', renderMultiSelectMenuHtml(MODE_OPTIONS, getPendingArray('draft', 'modes'), st.modes, 'draft', 'modes'));
        setHtml('ms-menu-draft-difficulty', renderMultiSelectMenuHtml(DIFFICULTY_OPTIONS, getPendingArray('draft', 'difficulties'), st.difficulties, 'draft', 'difficulties'));
        setHtml('ms-menu-draft-hsa-elective', renderMultiSelectMenuHtml(HSA_ELECTIVE_OPTIONS, getPendingArray('draft', 'hsaElectives'), st.hsaElectives, 'draft', 'hsaElectives'));
        setHtml('ms-menu-draft-hsa-science', renderMultiSelectMenuHtml(HSA_SCIENCE_OPTIONS, getPendingArray('draft', 'hsaSciences'), st.hsaSciences, 'draft', 'hsaSciences'));

        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        setTxt('ms-trigger-label-draft-grade', formatMultiTriggerSummary(st.grades, 'Chọn cấp/lớp...'));
        setTxt('ms-trigger-label-draft-subject', formatMultiTriggerSummary(st.subjects, 'Chọn môn học...'));
        setTxt('ms-trigger-label-draft-mode', formatMultiTriggerSummary(st.modes, 'Chọn dạng bài...'));
        setTxt('ms-trigger-label-draft-difficulty', formatMultiTriggerSummary(st.difficulties, 'Chọn mức độ...'));
        setTxt('ms-trigger-label-draft-hsa-elective', formatMultiTriggerSummary(st.hsaElectives, 'Chọn tự chọn HSA...'));
        setTxt('ms-trigger-label-draft-hsa-science', formatMultiTriggerSummary(st.hsaSciences, 'Chọn môn Khoa học...'));

        const payload = buildCategoryPayloadFromMultiState(st);
        setTxt('draft-category-preview', [payload.grade, payload.subject, payload.examMode, payload.difficulty].filter(Boolean).join(' • ') || 'Chưa chọn phân loại');
        if (window.lucide) lucide.createIcons();
    },

    toggleScheduleInputs(prefix) {
        const mode = document.getElementById(`${prefix}-schedule-mode`)?.value;
        document.getElementById(`${prefix}-duration-box`)?.classList.toggle('hidden', mode !== 'duration');
        document.getElementById(`${prefix}-window-box`)?.classList.toggle('hidden', mode !== 'window');
    },

    readFileAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = reject;
            r.readAsDataURL(file);
        });
    },

    async convertPdfToImages(pdfFile, onProgress) {
        const pdf = await pdfjsLib.getDocument({ data: await pdfFile.arrayBuffer() }).promise;
        const pages = [];
        for (let p = 1; p <= pdf.numPages; p++) {
            if (onProgress) onProgress(p, pdf.numPages);
            const page = await pdf.getPage(p);
            const vp = page.getViewport({ scale: 1.6 });
            const canvas = document.createElement('canvas');
            canvas.width = vp.width; canvas.height = vp.height;
            await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
            pages.push({ pageNumber: p, dataUrl: canvas.toDataURL('image/jpeg', 0.88) });
        }
        return pages;
    },

    async handleFileUpload(event) {
        const files = Array.from(event.target.files || []);
        if (!files.length) return;
        const prog = document.getElementById('upload-progress-text');
        prog.classList.remove('hidden');
        try {
            const appended = [];
            for (const f of files) {
                if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
                    appended.push(...await this.convertPdfToImages(f, (c, t) => { prog.textContent = `Đang render trang ${c}/${t}...`; }));
                } else if (f.type.startsWith('image/')) {
                    appended.push({ pageNumber: 0, dataUrl: await this.readFileAsDataUrl(f) });
                }
            }
            const startIdx = AdminState.draftPages.length;
            AdminState.draftPages.push(...appended);
            AdminState.draftPages = AdminState.draftPages.map((p, i) => ({ pageNumber: i + 1, dataUrl: p.dataUrl }));
            AdminState.draftPreviewPageIdx = startIdx;
            if (!document.getElementById('exam-title-input').value.trim()) {
                document.getElementById('exam-title-input').value = files[0].name.replace(/\.[^/.]+$/, '');
            }
            this.renderPreviewPage();
            await this.scanAllPagesAndBuildSheet(true);
        } finally {
            prog.classList.add('hidden');
            event.target.value = '';
        }
    },

    renderPreviewPage() {
        const box = document.getElementById('admin-preview-box');
        const pages = AdminState.draftPages;
        document.getElementById('preview-pages-count').textContent = pages.length;
        document.getElementById('delete-current-page-btn').disabled = pages.length === 0;
        document.getElementById('clear-uploaded-draft-btn').disabled = pages.length === 0 && !AdminState.draftOcrText;
        if (!pages.length) {
            document.getElementById('admin-page-indicator').textContent = '0 / 0';
            box.innerHTML = `<p class="text-xs text-slate-400 text-center px-6">Chưa có trang đề nào.</p>`;
            return;
        }
        AdminState.draftPreviewPageIdx = Math.max(0, Math.min(AdminState.draftPreviewPageIdx, pages.length - 1));
        const p = pages[AdminState.draftPreviewPageIdx];
        document.getElementById('admin-page-indicator').textContent = `${AdminState.draftPreviewPageIdx + 1} / ${pages.length}`;
        box.innerHTML = `<img src="${p.dataUrl}" class="max-w-full h-auto rounded-lg shadow-sm border border-slate-200">`;
    },

    async scanAllPagesAndBuildSheet(silent = false) {
        if (!AdminState.draftPages.length || AdminState.isOcrScanning) return;
        AdminState.isOcrScanning = true;
        try {
            const chunks = [];
            for (const p of AdminState.draftPages) {
                const res = await Tesseract.recognize(p.dataUrl, 'vie+eng');
                if (res?.data?.text) chunks.push(res.data.text.trim());
            }
            AdminState.draftOcrText = chunks.join('\n\n');
            document.getElementById('ocr-extracted-text').value = AdminState.draftOcrText;
            const count = this.parseMcqToDraftSheet(AdminState.draftOcrText);
            if (!silent) showToast(`Đã đưa ${count} câu 4 đáp án lên phiếu!`, 'success');
        } finally {
            AdminState.isOcrScanning = false;
        }
    },

    parseMcqToDraftSheet(rawText) {
        const clean = String(rawText || '').replace(/\r\n/g, '\n');
        const regex = /(?:^|\n)\s*câu\s+(\d+)\s*[\.:)]?/gi;
        const matches = [];
        let m;
        while ((m = regex.exec(clean)) !== null) matches.push({ num: parseInt(m[1], 10), start: m.index, len: m[0].length });
        if (!matches.length) return AdminState.draftQuestions.length;
        const nonMcq = AdminState.draftQuestions.filter(q => q.type !== 'mcq');
        const parsed = [];
        for (let i = 0; i < matches.length; i++) {
            const cur = matches[i];
            const block = clean.slice(cur.start + cur.len, i + 1 < matches.length ? matches[i + 1].start : clean.length);
            if (/đúng\s*\/\s*sai/i.test(block)) continue;
            if (/(?:^|[\s\n])a\s*[\.\:\)]/i.test(block) && /(?:^|[\s\n])b\s*[\.\:\)]/i.test(block) && /(?:^|[\s\n])c\s*[\.\:\)]/i.test(block) && /(?:^|[\s\n])d\s*[\.\:\)]/i.test(block)) {
                parsed.push({ number: cur.num, type: 'mcq', correctAnswer: 'A', statements: [], defaultNote: '' });
            }
        }
        AdminState.draftQuestions = sortQuestionsByNumberAsc([...parsed, ...nonMcq]);
        this.renderAnswerKeyList();
        return parsed.length;
    },

    initDefaultDraftQuestions(count) {
        const nonMcq = AdminState.draftQuestions.filter(q => q.type !== 'mcq');
        const mcq = Array.from({ length: count }, (_, i) => ({ number: i + 1, type: 'mcq', correctAnswer: 'A', statements: [], defaultNote: '' }));
        AdminState.draftQuestions = sortQuestionsByNumberAsc([...mcq, ...nonMcq]);
        this.renderAnswerKeyList();
    },

    renderAnswerKeyList() {
        const container = document.getElementById('admin-answer-key-list');
        if (!container) return;
        const units = Math.max(1, AdminState.draftQuestions.reduce((acc, q) => acc + (q.type === 'tf' ? (q.statements?.length || 0) : 1), 0));
        document.getElementById('points-per-question-hint').textContent = `${(10 / units).toFixed(2)} điểm / mục (${units} mục chấm)`;

        container.innerHTML = AdminState.draftQuestions.map((rawQ, idx) => {
            const q = normalizeQuestionItem(rawQ, idx + 1);
            AdminState.draftQuestions[idx] = q;
            const numHtml = `<div class="flex items-center gap-1.5"><span class="font-bold text-sm">Câu</span><input type="number" min="1" value="${q.number}" onchange="UploadExamModule.setQuestionNumber(${idx}, this.value)" class="w-16 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-extrabold text-indigo-700 text-center"></div>`;
            if (q.type === 'mcq') {
                return `<div class="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">${numHtml}<div class="flex items-center gap-1.5">${['A','B','C','D'].map(o => `<button type="button" onclick="UploadExamModule.setMcq(${idx},'${o}')" class="px-3 py-1 rounded-lg text-xs font-bold border ${q.correctAnswer===o?'bg-emerald-600 text-white border-emerald-600':'bg-white text-slate-700 border-slate-300'}">${o}</button>`).join('')}<button type="button" onclick="UploadExamModule.removeQuestion(${idx})" class="px-2 py-1 text-rose-600 font-bold">×</button></div></div>`;
            }
            if (q.type === 'short') {
                return `<div class="p-3 rounded-xl border border-amber-200 bg-amber-50/40 flex flex-wrap items-center justify-between gap-2">${numHtml}<div class="flex items-center gap-2 flex-1 sm:max-w-xs"><input type="text" value="${escapeHtml(q.correctAnswer)}" oninput="UploadExamModule.setShort(${idx},this.value)" class="flex-1 bg-white border border-amber-300 rounded-lg px-2.5 py-1 text-xs font-semibold"><button type="button" onclick="UploadExamModule.removeQuestion(${idx})" class="px-2 py-1 text-rose-600 font-bold">×</button></div></div>`;
            }
            return `<div class="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/35 space-y-2"><div class="flex items-center justify-between">${numHtml}<button type="button" onclick="UploadExamModule.addTfStatement(${idx})" class="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-xs font-semibold">+ Thêm ý</button></div><div class="space-y-1.5 pl-2 border-l-2 border-indigo-300">${q.statements.map((st, sIdx) => `<div class="p-2 rounded-lg bg-white border flex items-center justify-between"><span class="text-xs font-bold">${escapeHtml(st.label)}</span><div class="flex gap-1">${['Đúng','Sai'].map(v => `<button type="button" onclick="UploadExamModule.setTf(${idx},${sIdx},'${v}')" class="px-2.5 py-0.5 rounded text-xs font-bold border ${st.correctAnswer===v?'bg-emerald-600 text-white':'bg-white text-slate-700'}">${v}</button>`).join('')}<button type="button" onclick="UploadExamModule.removeTfStatement(${idx},${sIdx})" class="px-2 text-rose-600 font-bold">×</button></div></div>`).join('')}</div></div>`;
        }).join('');
    },

    setQuestionNumber(idx, val) {
        const list = AdminState.draftQuestions;
        const item = list[idx];
        const others = list.filter((_, i) => i !== idx);
        const occupied = new Set(others.map(q => parseInt(q.number, 10)));
        let num = Math.max(1, parseInt(val, 10) || getSmallestMissingQuestionNumber(list, idx));
        while (occupied.has(num)) num++;
        item.number = num;
        AdminState.draftQuestions = sortQuestionsByNumberAsc([item, ...others]);
        this.renderAnswerKeyList();
    },

    setMcq(idx, ans) { AdminState.draftQuestions[idx].correctAnswer = ans; this.renderAnswerKeyList(); },
    setShort(idx, val) { AdminState.draftQuestions[idx].correctAnswer = val; },
    removeQuestion(idx) { if (AdminState.draftQuestions.length > 1) { AdminState.draftQuestions.splice(idx, 1); this.renderAnswerKeyList(); } },
    addTfStatement(qIdx) { const q = AdminState.draftQuestions[qIdx]; q.statements = reindexTfStatements([...(q.statements || []), { correctAnswer: 'Đúng' }]); this.renderAnswerKeyList(); },
    removeTfStatement(qIdx, sIdx) { const q = AdminState.draftQuestions[qIdx]; q.statements.splice(sIdx, 1); q.statements = reindexTfStatements(q.statements); this.renderAnswerKeyList(); },
    setTf(qIdx, sIdx, val) { AdminState.draftQuestions[qIdx].statements[sIdx].correctAnswer = val; this.renderAnswerKeyList(); },

    async saveAndPublish() {
        const title = document.getElementById('exam-title-input').value.trim();
        const duration = parseInt(document.getElementById('exam-duration-input').value, 10) || 45;
        const myPid = String(AdminState.currentAdminSession?.privateId || '').toUpperCase();
        if (!myPid || !title || !AdminState.draftPages.length) return showToast('Vui lòng nhập tên đề và tải ít nhất 1 trang đề!', 'warning');
        const examId = 'exam_' + Date.now();
        await rtdb.ref(`exams/${examId}`).set({
            id: examId, title, durationMinutes: duration,
            ...buildCategoryPayloadFromMultiState(AdminState.multiSelectState.draft),
            adminPrivateId: myPid, createdByAdmin: AdminState.currentAdminSession.user,
            isLocked: Boolean(document.getElementById('draft-exam-locked')?.checked),
            scheduleMode: document.getElementById('draft-schedule-mode')?.value || 'always',
            createdAtTs: Date.now(), createdAt: new Date().toLocaleString('vi-VN'),
            pages: AdminState.draftPages, questions: sortQuestionsByNumberAsc(AdminState.draftQuestions)
        });
        showToast(`Đã xuất bản đề "${title}"!`, 'success');
        switchAdminTab('manage');
    }
};

// Giữ tương thích với các thuộc tính inline trong HTML
const handleExamFileUpload = (e) => UploadExamModule.handleFileUpload(e);
const scanAllDraftPagesAndBuildMcqSheet = (s) => UploadExamModule.scanAllPagesAndBuildSheet(s);
const rebuildMcqSheetFromOcrText = () => UploadExamModule.parseMcqToDraftSheet(document.getElementById('ocr-extracted-text').value);
const applyQuestionCount = () => UploadExamModule.initDefaultDraftQuestions(parseInt(document.getElementById('exam-qcount-input').value, 10) || 0);
const addDraftQuestion = (type) => { AdminState.draftQuestions.push({ number: getSmallestMissingQuestionNumber(AdminState.draftQuestions), type, correctAnswer: type === 'mcq' ? 'A' : '', statements: [] }); UploadExamModule.renderAnswerKeyList(); };
const saveAndPublishExam = () => UploadExamModule.saveAndPublish();
const toggleSpecialExamTrack = (scope, t) => scope === 'draft' ? UploadExamModule.toggleSpecialTrack(t) : AddVideoModule.toggleSpecialTrack(t);
const toggleScheduleInputs = (p) => UploadExamModule.toggleScheduleInputs(p);
const changeAdminPreviewPage = (d) => { AdminState.draftPreviewPageIdx = Math.max(0, Math.min(AdminState.draftPages.length - 1, AdminState.draftPreviewPageIdx + d)); UploadExamModule.renderPreviewPage(); };
const deleteCurrentDraftPage = () => { AdminState.draftPages.splice(AdminState.draftPreviewPageIdx, 1); AdminState.draftPages = AdminState.draftPages.map((p, i) => ({ pageNumber: i + 1, dataUrl: p.dataUrl })); UploadExamModule.renderPreviewPage(); };
const clearUploadedDraftExam = () => showCustomConfirm('Xóa đề đã tải', 'Xóa toàn bộ trang đề tạm?', () => { AdminState.draftPages = []; AdminState.draftOcrText = ''; UploadExamModule.renderPreviewPage(); });
const loadDemoVisualExam = () => { document.getElementById('exam-title-input').value = 'Đề Minh Họa Trực Quan'; AdminState.draftPages = [{ pageNumber: 1, dataUrl: '' }]; UploadExamModule.initDefaultDraftQuestions(4); };