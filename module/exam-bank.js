const ExamBankModule = {
    getAccessState(exam, nowTs = getEstimatedServerNow()) {
        if (!exam) return { canTake: false, label: 'Đã khóa', tone: 'rose' };
        if (exam.isLocked) return { canTake: false, label: 'Đang khóa', tone: 'rose' };
        if (exam.scheduleMode === 'duration') {
            const mins = Math.max(1, parseInt(exam.windowDurationMinutes, 10) || 60);
            const endTs = Number(exam.windowStartedAtTs || exam.createdAtTs || nowTs) + mins * 60000;
            return nowTs > endTs ? { canTake: false, label: `Hết hạn (${mins}p)`, tone: 'slate' } : { canTake: true, label: `Mở ${mins}p`, tone: 'emerald' };
        }
        if (exam.scheduleMode === 'window') {
            if (exam.openAtTs && nowTs < Number(exam.openAtTs)) return { canTake: false, label: 'Chưa mở', tone: 'amber' };
            if (exam.closeAtTs && nowTs > Number(exam.closeAtTs)) return { canTake: false, label: 'Đã đóng lịch', tone: 'slate' };
        }
        return { canTake: true, label: 'Đang mở thi', tone: 'emerald' };
    },

    renderGrid() {
        const grid = document.getElementById('admin-exams-grid');
        if (!grid) return;
        if (!AdminState.cachedExams.length) {
            grid.innerHTML = `<div class="col-span-full py-12 text-center text-slate-400 text-sm border-2 border-dashed border-slate-200 rounded-2xl">Chưa có đề thi nào được xuất bản.</div>`;
            return;
        }
        const nowTs = getEstimatedServerNow();
        const badgeMap = {
            emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
            rose: 'bg-rose-50 text-rose-700 border-rose-200',
            amber: 'bg-amber-50 text-amber-800 border-amber-200',
            slate: 'bg-slate-100 text-slate-600 border-slate-200'
        };
        grid.innerHTML = AdminState.cachedExams.map(ex => {
            const access = this.getAccessState(ex, nowTs);
            return `
                <div class="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs flex flex-col">
                    <div class="h-36 bg-slate-100 relative overflow-hidden flex items-center justify-center border-b border-slate-100">
                        ${ex.pages?.[0]?.dataUrl ? `<img src="${ex.pages[0].dataUrl}" class="w-full h-full object-cover object-top">` : `<span class="text-xs text-slate-400">Không có ảnh</span>`}
                        <span class="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-slate-900/75 text-white text-[11px] font-semibold">${ex.pages?.length || 0} trang</span>
                        <span class="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${badgeMap[access.tone] || badgeMap.slate}">${escapeHtml(access.label)}</span>
                    </div>
                    <div class="p-4 flex-1 flex flex-col justify-between space-y-3">
                        <div>
                            <div class="mb-1.5 inline-block px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">${escapeHtml(formatCategoryBadgeText(ex))}</div>
                            <h4 class="font-bold text-slate-900 text-sm line-clamp-2">${escapeHtml(ex.title)}</h4>
                            <p class="text-xs text-slate-500 mt-1">${ex.durationMinutes} phút • ${ex.questions?.length || 0} câu</p>
                        </div>
                        <div class="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100">
                            <button type="button" onclick="openEditPublishedExamModal('${ex.id}')" class="py-1.5 px-2 rounded-xl bg-indigo-50 text-indigo-700 text-[11px] font-bold">Sửa & Đáp án</button>
                            <button type="button" onclick="toggleQuickLockExam('${ex.id}')" class="py-1.5 px-2 rounded-xl bg-amber-50 text-amber-800 text-[11px] font-bold">${ex.isLocked ? 'Mở khóa' : 'Khóa đề'}</button>
                            <button type="button" onclick="deleteExam('${ex.id}')" class="py-1.5 px-2 rounded-xl bg-rose-50 text-rose-600 text-[11px] font-semibold">Xóa đề</button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }
};

const renderManagedExamsGrid = () => ExamBankModule.renderGrid();
const toggleQuickLockExam = async (id) => { const ex = AdminState.cachedExams.find(e => e.id === id); if (ex) await rtdb.ref(`exams/${id}/isLocked`).set(!ex.isLocked); };
const deleteExam = (id) => showCustomConfirm('Xóa đề thi', 'Xóa đề thi này?', () => rtdb.ref(`exams/${id}`).remove());
const openExamScheduleModal = (id) => { AdminState.editingScheduleExamId = id; const m = document.getElementById('exam-schedule-modal'); m.classList.remove('hidden'); m.classList.add('flex'); };
const closeExamScheduleModal = () => { AdminState.editingScheduleExamId = null; const m = document.getElementById('exam-schedule-modal'); m.classList.add('hidden'); m.classList.remove('flex'); };
const saveExamScheduleModal = async () => {
    if (!AdminState.editingScheduleExamId) return;
    await rtdb.ref(`exams/${AdminState.editingScheduleExamId}`).update({
        isLocked: Boolean(document.getElementById('modal-exam-locked').checked),
        scheduleMode: document.getElementById('modal-schedule-mode').value
    });
    closeExamScheduleModal();
};
const openEditPublishedExamModal = (id) => {
    const ex = AdminState.cachedExams.find(e => e.id === id);
    if (!ex) return;
    AdminState.editingPublishedExamId = id;
    AdminState.editingExamQuestions = sortQuestionsByNumberAsc((ex.questions || []).map((q, i) => normalizeQuestionItem(q, i + 1)));
    document.getElementById('edit-exam-title-input').value = ex.title || '';
    document.getElementById('edit-exam-duration-input').value = ex.durationMinutes || 45;
    const m = document.getElementById('edit-published-exam-modal');
    m.classList.remove('hidden'); m.classList.add('flex');
};
const closeEditPublishedExamModal = () => { AdminState.editingPublishedExamId = null; const m = document.getElementById('edit-published-exam-modal'); m.classList.add('hidden'); m.classList.remove('flex'); };
const saveEditedPublishedExam = async () => {
    if (!AdminState.editingPublishedExamId) return;
    await rtdb.ref(`exams/${AdminState.editingPublishedExamId}`).update({
        title: document.getElementById('edit-exam-title-input').value.trim(),
        durationMinutes: parseInt(document.getElementById('edit-exam-duration-input').value, 10) || 45,
        questions: sortQuestionsByNumberAsc(AdminState.editingExamQuestions)
    });
    closeEditPublishedExamModal();
    showToast('Đã lưu cập nhật đề!', 'success');
};