const SubmissionsModule = {
    syncExamFilterOptions() {
        const sel = document.getElementById('sub-filter-exam');
        if (!sel) return;
        const prev = sel.value;
        sel.innerHTML = `<option value="">Tất cả đề thi</option>` + AdminState.cachedExams.map(ex => `<option value="${escapeHtml(ex.id)}">${escapeHtml(ex.title)}</option>`).join('');
        if (prev) sel.value = prev;
    },

    getFiltered() {
        const q = (document.getElementById('sub-filter-search')?.value || '').trim().toLowerCase();
        const exId = document.getElementById('sub-filter-exam')?.value || '';
        const fb = document.getElementById('sub-filter-feedback')?.value || '';
        return AdminState.cachedSubmissions.filter(s => {
            if (exId && s.examId !== exId) return false;
            const hasFb = Boolean(s.feedback && (s.feedback.overallComment || (s.feedback.questionComments || []).some(c => c && c.trim())));
            if (fb === 'reviewed' && !hasFb) return false;
            if (fb === 'unreviewed' && hasFb) return false;
            if (q && !`${s.studentName || ''} ${s.studentUser || ''} ${s.examTitle || ''}`.toLowerCase().includes(q)) return false;
            return true;
        });
    },

    renderPanel() {
        const groupsEl = document.getElementById('student-groups-list');
        const viewEl = document.getElementById('selected-student-submissions-view');
        const subsEl = document.getElementById('submissions-list-container');
        if (!groupsEl || !viewEl || !subsEl) return;

        const map = new Map();
        for (const s of this.getFiltered()) {
            const key = String(s.studentUser || s.studentName || 'unknown').toLowerCase();
            if (!map.has(key)) map.set(key, { key, studentName: s.studentName || 'Học sinh', studentUser: s.studentUser || '', subs: [] });
            map.get(key).subs.push(s);
        }
        const groups = Array.from(map.values());
        if (!groups.length) {
            groupsEl.classList.remove('hidden'); viewEl.classList.add('hidden');
            groupsEl.innerHTML = `<div class="py-10 text-center text-slate-400 text-xs border-2 border-dashed border-slate-200 rounded-2xl">Chưa có bài làm nào.</div>`;
            return;
        }
        if (AdminState.selectedStudentGroupKey && map.has(AdminState.selectedStudentGroupKey)) {
            const g = map.get(AdminState.selectedStudentGroupKey);
            groupsEl.classList.add('hidden'); viewEl.classList.remove('hidden');
            document.getElementById('active-student-group-title').textContent = `${g.studentName} — ${g.subs.length} bài`;
            subsEl.innerHTML = g.subs.map(s => `
                <div onclick="SubmissionsModule.openReview('${s.id}')" class="p-3.5 rounded-xl border cursor-pointer ${s.id === AdminState.selectedReviewSubmissionId ? 'border-indigo-500 bg-indigo-50/70' : 'border-slate-200 bg-white'}">
                    <div class="flex justify-between gap-2"><div class="font-bold text-sm truncate">${escapeHtml(s.examTitle)}</div><span class="px-2 py-0.5 rounded bg-slate-900 text-emerald-400 text-xs font-extrabold">${Number(s.score || 0).toFixed(2)}đ</span></div>
                    <div class="text-[11px] text-slate-500 mt-1">${escapeHtml(s.submittedAt || '')}</div>
                </div>
            `).join('');
            return;
        }
        groupsEl.classList.remove('hidden'); viewEl.classList.add('hidden');
        groupsEl.innerHTML = groups.map(g => `
            <button type="button" onclick="AdminState.selectedStudentGroupKey='${escapeHtml(g.key)}';SubmissionsModule.renderPanel();" class="w-full text-left p-4 rounded-xl border border-slate-200 hover:border-indigo-400 bg-white flex items-center justify-between">
                <div><div class="font-bold text-sm text-slate-900">${escapeHtml(g.studentName)}</div><div class="text-xs text-slate-500">${g.subs.length} bài đã nộp</div></div>
                <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400"></i>
            </button>
        `).join('');
        if (window.lucide) lucide.createIcons();
    },

    openReview(subId, preserve = false) {
        const sub = AdminState.cachedSubmissions.find(s => s.id === subId);
        if (!sub) return;
        AdminState.selectedReviewSubmissionId = subId;
        const prevOverall = document.getElementById('rev-overall-comment')?.value || '';
        document.getElementById('submission-review-placeholder').classList.add('hidden');
        document.getElementById('submission-review-panel').classList.remove('hidden');
        document.getElementById('rev-student-name').textContent = `Học sinh: ${sub.studentName}`;
        document.getElementById('rev-exam-title').textContent = sub.examTitle;
        document.getElementById('rev-meta').textContent = `Nộp lúc: ${sub.submittedAt || ''}`;
        document.getElementById('rev-score').textContent = `${Number(sub.score || 0).toFixed(2)}đ`;
        document.getElementById('rev-correct-count').textContent = sub.correctCount ?? 0;
        document.getElementById('rev-wrong-count').textContent = sub.wrongCount ?? 0;
        document.getElementById('rev-unanswered-count').textContent = sub.unansweredCount ?? 0;
        document.getElementById('rev-overall-comment').value = preserve ? prevOverall : (sub.feedback?.overallComment || '');
        const saved = sub.feedback?.questionComments || [];
        document.getElementById('rev-questions-list').innerHTML = (sub.details || []).map((d, i) => `
            <div class="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5">
                <div class="text-xs font-bold">${escapeHtml(d.label || `Câu ${d.number}`)} • HS: ${escapeHtml(d.studentAnswer || '—')} / ĐA: ${escapeHtml(d.correctAnswer || '—')}</div>
                <input type="text" value="${escapeHtml(saved[i] || '')}" class="rev-q-comment-input w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs" placeholder="Nhận xét riêng...">
            </div>
        `).join('');
    },

    async saveFeedback() {
        if (!AdminState.selectedReviewSubmissionId) return;
        await rtdb.ref(`submissions/${AdminState.selectedReviewSubmissionId}/feedback`).set({
            overallComment: document.getElementById('rev-overall-comment').value.trim(),
            questionComments: Array.from(document.querySelectorAll('.rev-q-comment-input')).map(i => i.value.trim()),
            reviewedBy: AdminState.currentAdminSession?.displayName || 'Admin',
            reviewedAt: new Date().toLocaleString('vi-VN')
        });
        showToast('Đã lưu & gửi nhận xét!', 'success');
    }
};

const handleSubmissionFilterChange = () => SubmissionsModule.renderPanel();
const backToStudentGroupsList = () => { AdminState.selectedStudentGroupKey = null; AdminState.selectedReviewSubmissionId = null; document.getElementById('submission-review-panel').classList.add('hidden'); document.getElementById('submission-review-placeholder').classList.remove('hidden'); SubmissionsModule.renderPanel(); };
const saveAdminFeedbackForSubmission = () => SubmissionsModule.saveFeedback();