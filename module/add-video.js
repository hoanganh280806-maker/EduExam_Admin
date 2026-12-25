const AddVideoModule = {
    init() { this.updateUi(); },
    syncSubjects() {
        const st = AdminState.multiSelectState.video;
        const avail = new Set(getUnionSubjectsForGrades(st.grades));
        st.subjects = (st.subjects || []).filter(s => avail.has(s));
    },
    toggleLevelGroup(levelGroup) {
        const st = AdminState.multiSelectState.video;
        const targets = levelGroup === 'THPT' ? ['Lớp 10', 'Lớp 11', 'Lớp 12'] : ['Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9'];
        const allPresent = targets.every(g => st.grades.includes(g));
        st.grades = allPresent ? st.grades.filter(g => !targets.includes(g)) : [...new Set([...st.grades, ...targets])];
        this.syncSubjects();
        this.updateUi();
    },
    toggleSpecialTrack(trackName) {
        const st = AdminState.multiSelectState.video;
        const idx = st.grades.indexOf(trackName);
        if (idx === -1) st.grades.push(trackName);
        else st.grades.splice(idx, 1);
        this.syncSubjects();
        this.updateUi();
    },
    updateUi() {
        const st = AdminState.multiSelectState.video;
        const availSubjects = getUnionSubjectsForGrades(st.grades);
        const setHtml = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
        setHtml('ms-menu-video-grade', renderMultiSelectMenuHtml(GRADE_OPTIONS_GROUPED, getPendingArray('video', 'grades'), st.grades, 'video', 'grades', true));
        setHtml('ms-menu-video-subject', renderMultiSelectMenuHtml(availSubjects, getPendingArray('video', 'subjects'), st.subjects, 'video', 'subjects'));
        setHtml('ms-menu-video-mode', renderMultiSelectMenuHtml(MODE_OPTIONS, getPendingArray('video', 'modes'), st.modes, 'video', 'modes'));
        setHtml('ms-menu-video-difficulty', renderMultiSelectMenuHtml(DIFFICULTY_OPTIONS, getPendingArray('video', 'difficulties'), st.difficulties, 'video', 'difficulties'));
        setHtml('ms-menu-video-hsa-elective', renderMultiSelectMenuHtml(HSA_ELECTIVE_OPTIONS, getPendingArray('video', 'hsaElectives'), st.hsaElectives, 'video', 'hsaElectives'));
        setHtml('ms-menu-video-hsa-science', renderMultiSelectMenuHtml(HSA_SCIENCE_OPTIONS, getPendingArray('video', 'hsaSciences'), st.hsaSciences, 'video', 'hsaSciences'));

        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        setTxt('ms-trigger-label-video-grade', formatMultiTriggerSummary(st.grades, 'Chọn cấp/lớp...'));
        setTxt('ms-trigger-label-video-subject', formatMultiTriggerSummary(st.subjects, 'Chọn môn học...'));
        setTxt('ms-trigger-label-video-mode', formatMultiTriggerSummary(st.modes, 'Chọn dạng bài...'));
        setTxt('ms-trigger-label-video-difficulty', formatMultiTriggerSummary(st.difficulties, 'Chọn mức độ...'));
        setTxt('ms-trigger-label-video-hsa-elective', formatMultiTriggerSummary(st.hsaElectives, 'Chọn tự chọn HSA...'));
        setTxt('ms-trigger-label-video-hsa-science', formatMultiTriggerSummary(st.hsaSciences, 'Chọn môn Khoa học...'));

        const payload = buildCategoryPayloadFromMultiState(st);
        setTxt('video-category-preview', [payload.grade, payload.subject, payload.examMode, payload.difficulty].filter(Boolean).join(' • ') || 'Chưa chọn phân loại');
        if (window.lucide) lucide.createIcons();
    },
    extractYouTubeEmbedUrl(url) {
        const m = String(url || '').trim().match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
        return m?.[1] ? `https://www.youtube.com/embed/${m[1]}` : '';
    },
    buildPlayerHtml(videoObj) {
        const url = String(videoObj?.videoUrl || '').trim();
        const yt = this.extractYouTubeEmbedUrl(url);
        if (yt) return `<iframe src="${escapeHtml(yt)}" class="w-full h-full border-0" allowfullscreen></iframe>`;
        if (url) return `<video src="${escapeHtml(url)}" controls class="w-full h-full object-contain bg-black"></video>`;
        return '<span>Chưa có link video.</span>';
    },
    previewUrl() {
        const url = (document.getElementById('video-url-input')?.value || '').trim();
        document.getElementById('video-preview-container').innerHTML = url ? this.buildPlayerHtml({ videoUrl: url }) : 'Dán link YouTube hoặc link video để xem trước tại đây.';
        document.getElementById('clear-video-source-btn')?.classList.toggle('hidden', !url);
    },
    async saveAndPublish() {
        const title = document.getElementById('video-title-input').value.trim();
        const videoUrl = document.getElementById('video-url-input').value.trim();
        const description = document.getElementById('video-desc-input').value.trim();
        const myPid = String(AdminState.currentAdminSession?.privateId || '').toUpperCase();
        if (!myPid || !title || !videoUrl) return showToast('Vui lòng nhập tên video và link video!', 'warning');
        const videoId = 'vid_' + Date.now();
        await rtdb.ref(`videos/${videoId}`).set({
            id: videoId, title, videoUrl, description,
            ...buildCategoryPayloadFromMultiState(AdminState.multiSelectState.video),
            adminPrivateId: myPid, createdByAdmin: AdminState.currentAdminSession.user,
            createdAtTs: Date.now(), createdAt: new Date().toLocaleString('vi-VN')
        });
        document.getElementById('video-title-input').value = '';
        document.getElementById('video-url-input').value = '';
        document.getElementById('video-desc-input').value = '';
        this.previewUrl();
        showToast('Đã xuất bản video dạy học!', 'success');
        switchAdminTab('video-bank');
    }
};

const toggleVideoLevelGroup = (g) => AddVideoModule.toggleLevelGroup(g);
const handleVideoUrlOrFilePreview = () => AddVideoModule.previewUrl();
const clearSelectedVideoSource = () => { document.getElementById('video-url-input').value = ''; AddVideoModule.previewUrl(); };
const clearTeachingVideoDraft = () => { document.getElementById('video-title-input').value = ''; clearSelectedVideoSource(); };
const saveAndPublishTeachingVideo = () => AddVideoModule.saveAndPublish();