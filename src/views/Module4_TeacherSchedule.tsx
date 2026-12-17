import { recordSortTime } from '../lib/listOrder';
import { lessonPauseLabel, pauseReasonName } from '../lib/classPause';
import { ReportSelect } from '../components/ReportSelect';
import { canReviewSession, sessionCompletionWarning } from '../lib/sessionAlerts';
import { GeminiConnectionStatus } from '../components/GeminiConnectionStatus';
import { TeacherChatThread } from '../components/TeacherChatThread';
import { ChatHistoryControls } from '../components/ChatHistoryControls';
import { confirmAction } from '../components/ConfirmAction';
import { ASSISTANT_QUICK_PROMPTS } from '../lib/assistantPrompts';
import { TeachingSessionDetails } from '../components/TeachingSessionDetails';
import { teachingSessionDetails, teachingScheduleEntries, type TeachingLesson } from '../lib/teachingSessionDetails';
import { useBusinessValue, useBusinessStatus, waitForBusinessSave } from '../lib/businessPersistence';
import { PaginatedTableBody } from '../components/Pagination';
import { usePermissions } from '../hooks/usePermissions';
import { resolveAccountTeacher } from '../lib/evaluation';
import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { ClassItem } from '../types';
import { useTeacherChatHistory } from '../hooks/useTeacherChatHistory';
import { materialForSessionDate, teachingWeekForDate } from '../lib/teacherScheduleMaterials';
import { scheduledClassStart } from '../lib/classSessionTiming';
import { showStoppedClassSession } from '../lib/stoppedClassSchedule';
import {
  Calendar,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  X,
  CheckCircle,
  Phone,
  Trash2
} from 'lucide-react';

export const Module4_TeacherSchedule: React.FC = () => {
  const businessStatus=useBusinessStatus();
  const [datedLessons] = useBusinessValue<TeachingLesson[]>('dated_lessons');
  const initialWeek = teachingWeekForDate(new Date());
  const { can, requirePermission, portal } = usePermissions();
  const {
    incidents, classes, setClasses, students, teachers, showToast, currentUser,
    timeSlots, subjects, levels, sopDocuments, ragBotConfig, users
  } = useApp();

  const [contactModalOpen, setContactModalOpen] = useState(false);
  const contactOperations = () => setContactModalOpen(true);
  const [fromDate, setFromDate] = useState(initialWeek.from);
  const [toDate, setToDate] = useState(initialWeek.to);

  // Only teacher questions are persisted. AI answers remain in memory.
  const [isKnowledgeBotOpen, setIsKnowledgeBotOpen] = useState(false);
  const [chatSize, setChatSize] = useState({ width: 1040, height: 800 });
  const resizeChat = (width: number, height: number) => {
    setChatSize({
      width: Math.min(Math.max(320, width), window.innerWidth - 48),
      height: Math.min(Math.max(400, height), window.innerHeight - 48),
    });
  };
  const handleChatResize = (event: React.PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const handle = event.currentTarget;
    const bounds = handle.parentElement!.getBoundingClientRect();
    const startX = event.clientX, startY = event.clientY;
    handle.setPointerCapture(event.pointerId);
    handle.onpointermove = move => resizeChat(bounds.width + startX - move.clientX, bounds.height + startY - move.clientY);
    handle.onlostpointercapture = () => {
      handle.onpointermove = null;
      handle.onlostpointercapture = null;
    };
  };
  const [chatInput, setChatInput] = useState('');
  const chatPermission=portal==='TEACHER'?'Sử dụng AI hỗ trợ nhận xét và chatbot giảng dạy':'Sử dụng chatbot tra cứu quy chế và nghiệp vụ';
  const knowledgeChat=useTeacherChatHistory(currentUser.id,isKnowledgeBotOpen && can(chatPermission),sopDocuments,ragBotConfig);
  const handleClearChat=async()=>{
    if(!await confirmAction('Bạn có muốn xóa cuộc trò chuyện này không? Thao tác này không thể khôi phục.'))return;
    if(await knowledgeChat.remove()){setChatInput('');showToast('Đã xóa cuộc trò chuyện.','info');}
  };

  // Trạng thái buổi học: CHUA_DIEN_RA (chưa diễn ra), DANG_HOC (đang học), DA_HOAN_THANH (đã hoàn thành)
  const [classLiveStatus, setClassLiveStatus] = useState<'CHUA_DIEN_RA' | 'DANG_HOC' | 'DA_HOAN_THANH'>('CHUA_DIEN_RA');

  const quickQuestions = ASSISTANT_QUICK_PROMPTS;

  const handleSendQuestion = async (questionText?: string) => {
    if (!requirePermission(chatPermission)) return;
    const q=(questionText||chatInput).trim();
    if(!q||knowledgeChat.isBusy)return;
    setChatInput('');
    if(!await knowledgeChat.send(q))setChatInput(q);
  };

  const [selectedClassId, setSelectedClass] = useState<string | null>(null);
  const selectedClass = classes.find(cls => cls.id === selectedClassId) || null;
  const [selectedSessionNum, setSelectedSessionNum] = useState<number>(1);
  const [selectedSessionDate, setSelectedSessionDate] = useState('');

  // Nhận xét do giáo viên nhập
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [reviewStudentName, setReviewStudentName] = useState('');
  const [reviewStudentId, setReviewStudentId] = useState('');
  const [reviewText, setReviewText] = useState('');

  const handleOpenClassModal = (cls: ClassItem, sessionNum: number = 1, sessionDate = fromDate) => {
    const time=teachingScheduleEntries(cls).find(entry=>entry.session===sessionNum)?.time || '';
    const detail=teachingSessionDetails(cls,sessionNum,sessionDate,time,datedLessons,timeSlots,new Date());
    if (!materialForSessionDate(cls.materials || [],sessionNum,sessionDate) || detail.lifecycleStatus==='NGHI_HOC' || detail.active?.status==='Nghỉ có phép' || (cls.paused && !detail.lesson)) return;
    if (!requirePermission('Vào phòng học và xem học liệu lớp được giao')) return;
    setSelectedClass(cls.id);
    setSelectedSessionNum(sessionNum);
    setSelectedSessionDate(sessionDate);
    const storedSession = cls.activeSessions?.[sessionNum];
    const currStatus = storedSession?.dateStr.match(/\d{4}-\d{2}-\d{2}/)?.[0] === sessionDate
      ? storedSession.status
      : undefined;
    if (currStatus === 'Đã hoàn thành') {
      setClassLiveStatus('DA_HOAN_THANH');
    } else if (currStatus === 'Đang học' || (
      storedSession?.dateStr.match(/\d{4}-\d{2}-\d{2}/)?.[0] === sessionDate && storedSession.checkinTime
    )) {
      setClassLiveStatus('DANG_HOC');
    } else {
      setClassLiveStatus('CHUA_DIEN_RA');
    }
  };

  const handleEnterClassroom = () => {
    if (!requirePermission('Vào phòng học và xem học liệu lớp được giao')) return;
    if (!requirePermission("Giáo viên Check-in / Check-out vào ca dạy")) return;
    if (selectedClassCoverAssignment && selectedClassCoverAssignment.teacherId !== currentTeacher?.id) {
      showToast(`Ca này đang được dạy thay bởi ${selectedClassCoverAssignment.teacherName}.`, 'warning');
      return;
    }
    if (!selectedClass) return;
    const classroom = teachingSessionDetails(selectedClass, selectedSessionNum, selectedSessionDate || fromDate, selectedClassSchedule.find(entry => entry.session === selectedSessionNum)?.time || '', datedLessons, timeSlots, new Date());
    if (classroom.actionLabel === 'Xem lại bản ghi') {
      if (classroom.recordingUrl) window.open(classroom.recordingUrl, '_blank', 'noopener,noreferrer');
      else showToast('Buổi học chưa có link kết thúc/xem lại.', 'info');
      return;
    }
    if (classroom.status === 'CHUA_HOC') {
      showToast('Buổi học chưa diễn ra. Vui lòng vào học khi đến giờ bắt đầu.', 'info');
      return;
    }
    if (!materialForSessionDate(selectedClass.materials || [],selectedSessionNum,selectedSessionDate || fromDate) || classroom.lifecycleStatus==='NGHI_HOC' || classroom.active?.status==='Nghỉ có phép') return;
    if (!classroom.roomUrl) {
      showToast('Lớp học này chưa có link phòng Zoom/ClassIn do Vận hành gán!', 'warning');
      return;
    }
    const schedule = selectedClassSchedule.find(entry => entry.session === selectedSessionNum);
    const sessionDate = schedule ? weekDates.find(date => {
      const dateValue = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      return dateValue === selectedSessionDate;
    }) || weekDates[schedule.dayIndex] : new Date(`${selectedSessionDate || fromDate}T00:00:00`);
    const dateStr = `${sessionDate.getFullYear()}-${String(sessionDate.getMonth() + 1).padStart(2, '0')}-${String(sessionDate.getDate()).padStart(2, '0')}`;
    const scheduledStart = schedule ? scheduledClassStart(dateStr, schedule.time) : null;
    if (!scheduledStart) {
      showToast('Chưa xác định được giờ bắt đầu của buổi học.', 'warning');
      return;
    }
    const now = new Date();
    const storedSession = selectedClass.activeSessions?.[selectedSessionNum];
    const activeSession = storedSession?.dateStr.match(/\d{4}-\d{2}-\d{2}/)?.[0] === dateStr
      ? storedSession
      : undefined;
    if (activeSession?.checkoutAt || classroom.lesson?.checkoutAt || activeSession?.status === 'Đã hoàn thành') {
      window.open(classroom.actionUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    if (activeSession?.status === 'Đang học' && (activeSession.checkinAt || activeSession.checkinTime)) {
      window.open(classroom.roomUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    if (classroom.status !== 'DANG_HOC') {
      window.open(classroom.actionUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    const checkinTime = now.toTimeString().slice(0, 8);
    const teacherAttendance = now.getTime() >= scheduledStart.getTime() + 60_000 ? 'LATE' : 'ATTENDED';
    setClasses(previous => previous.map(cls => cls.id === selectedClass.id ? {
      ...cls,
      activeSessions: {
        ...(cls.activeSessions || {}),
        [selectedSessionNum]: {
          ...(activeSession || {}),
          sessionNum: selectedSessionNum,
          dateStr: `${dateStr} ${schedule?.time || activeSession?.dateStr.split(' ').slice(1).join(' ') || ''}`.trim(),
          title: classroom.title,
          status: 'Đang học',
          materialGv: classroom.slide,
          materialHs: classroom.studentMaterial,
          exerciseLms: classroom.exercise,
          checkinTime,
          checkinAt: now.toISOString(),
          checkinUserId: currentUser.id,
          teacherAttendance,
          checkinBy: currentUser.name
        }
      }
    } : cls));
    setClassLiveStatus('DANG_HOC');
    showToast(`Đã ghi nhận ${currentUser.name} vào lớp lúc ${checkinTime}. Chuyên cần: ${teacherAttendance === 'ATTENDED' ? 'Có mặt' : 'Đi muộn'}.`, teacherAttendance === 'ATTENDED' ? 'success' : 'warning');
    window.open(classroom.roomUrl, '_blank', 'noopener,noreferrer');
  };

  const handleConfirmCompleteSession = async () => {
    if (!requirePermission('Giáo viên Check-in / Check-out vào ca dạy') || !selectedClass || businessStatus.saving) return;
    if (selectedClassCoverAssignment && selectedClassCoverAssignment.teacherId !== currentTeacher?.id) return;
    if (!checkoutFacts.checkinAt || checkoutFacts.checkoutAt || ['HUY','NGHI_HOC'].includes(checkoutFacts.status || '')) {
      showToast('Chỉ kết thúc buổi đã check-in và chưa checkout.', 'warning'); return;
    }
    if (!await confirmAction('Kết thúc lớp và ghi nhận checkout? Kết thúc sớm hơn 5 phút sẽ được ghi nhận để lọc ca chưa hoàn tất.')) return;
    const checkoutAt=new Date().toISOString();
    const time=selectedClassSchedule.find(entry=>entry.session===selectedSessionNum)?.time;
    if(!time){showToast('Chưa xác định được khung giờ buổi học.', 'error');return;}
    setClasses(previous=>previous.map(cls=>{
      if(cls.id!==selectedClass.id)return cls;
      const active=selectedDetail?.active;
      return {...cls,activeSessions:{...cls.activeSessions,[selectedSessionNum]:{
        ...(active || {sessionNum:selectedSessionNum,dateStr:selectedSessionDate+' '+time,title:selectedDetail?.title || '',materialGv:selectedDetail?.slide || '',materialHs:selectedDetail?.studentMaterial || '',exerciseLms:selectedDetail?.exercise || ''}),
        status:'Đã hoàn thành',checkinAt:checkoutFacts.checkinAt!,checkoutAt,checkoutUserId:currentUser.id
      }}};
    }));
    try {await waitForBusinessSave();setClassLiveStatus('DA_HOAN_THANH');showToast('Đã lưu checkout. Có thể nhập nhận xét học sinh.', 'success');}
    catch(error){showToast(error instanceof Error ? error.message : 'Chưa lưu được giờ kết thúc.', 'error');}
  };

  const handleOpenReview = (studentId: string, studentName: string) => {
    if (!requirePermission('Giáo viên Check-in / Check-out vào ca dạy')) return;
    if (!reviewUnlocked) { showToast('Cần kết thúc lớp hoặc chờ hệ thống ghi nhận checkout đúng giờ trước khi nhận xét.', 'warning'); return; }
    setReviewStudentName(studentName); setReviewStudentId(studentId);
    setReviewText(selectedClass?.activeSessions?.[selectedSessionNum]?.feedback?.[studentId] || '');
    setIsReviewModalOpen(true);
  };
  const handleSaveReview = async () => {
    if (!requirePermission('Giáo viên Check-in / Check-out vào ca dạy')) return;
    if (!selectedClass || !reviewUnlocked || !reviewText.trim()) {
      showToast('Chỉ nhập nhận xét sau khi buổi học đã ghi nhận checkout.', 'warning'); return;
    }
    setClasses(previous => previous.map(cls => {
      if (cls.id !== selectedClass.id) return cls;
      const session=cls.activeSessions?.[selectedSessionNum];
      if (!session || session.dateStr.match(/\d{4}-\d{2}-\d{2}/)?.[0] !== selectedSessionDate) return cls;
      return {...cls,activeSessions:{...cls.activeSessions,[selectedSessionNum]:{...session,feedback:{...session.feedback,[reviewStudentId]:reviewText.trim()}}}};
    }));
    try { await waitForBusinessSave(); setIsReviewModalOpen(false); showToast('Đã lưu nhận xét.', 'success'); }
    catch(error) { showToast(error instanceof Error ? error.message : 'Chưa lưu được nhận xét.', 'error'); }
  };

  const isTeacherAccount = currentUser.role === 'Giáo viên Giảng dạy';
  const ownTeacher = resolveAccountTeacher(currentUser, teachers, users);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(ownTeacher?.id || teachers[0]?.id || '');
  const currentTeacher = isTeacherAccount ? ownTeacher : teachers.find(t => t.id === selectedTeacherId);

  const isPrimaryTeacherForClass = (cls: ClassItem) => Boolean(currentTeacher && cls.teacherId === currentTeacher.id);
  const teacherClasses = classes.filter(cls =>
    isPrimaryTeacherForClass(cls) ||
    cls.coverAssignments?.some(assignment =>
      assignment.teacherId === currentTeacher?.id &&
      assignment.dateStr >= fromDate &&
      assignment.dateStr <= toDate
    )
  );

  const scheduleEntriesForClass = teachingScheduleEntries;

  const selectedWeekMaterial = (cls: ClassItem, session: number, date: string) =>
    materialForSessionDate(cls.materials || [], session, date);

  const weekDates = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${fromDate}T00:00:00`);
    date.setDate(date.getDate() + index);
    return date;
  });
  const dateStringForWeekDay = (dayIndex: number) => {
    const date = weekDates[dayIndex];
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const weekDayNames = ['Thứ 2 / Mon', 'Thứ 3 / Tue', 'Thứ 4 / Wed', 'Thứ 5 / Thu', 'Thứ 6 / Fri', 'Thứ 7 / Sat', 'Chủ nhật / Sun'];
  const timetableSlots = Array.from(new Set(teacherClasses.flatMap(cls => scheduleEntriesForClass(cls)
    .filter(entry => !cls.startDate || dateStringForWeekDay(entry.dayIndex) >= cls.startDate)
    .map(entry => entry.time)))).sort((a, b) => a.localeCompare(b));
  const teacherScheduleRows = timetableSlots.map(time => ({
    time,
    days: weekDates.map((_, dayIndex) => teacherClasses.flatMap(cls =>
      scheduleEntriesForClass(cls)
        .filter(entry => entry.time === time && entry.dayIndex === dayIndex)
        .flatMap(entry => {
          const lesson=datedLessons.find(item=>item.classId===cls.id && item.date===dateStringForWeekDay(dayIndex)
            && timeSlots.find(slot=>slot.id===item.timeSlotId)?.timeRange.replace(/\s/g,'')===entry.time.replace(/\s/g,''));
          if(!showStoppedClassSession(cls,dateStringForWeekDay(dayIndex),entry.time,lesson))return [];
          if (cls.startDate && dateStringForWeekDay(dayIndex) < cls.startDate) return [];
          if (cls.endDate && dateStringForWeekDay(dayIndex) > cls.endDate) return [];
          if (!selectedWeekMaterial(cls,entry.session,dateStringForWeekDay(dayIndex))) return [];
          if (['Dừng lớp','Đã kết thúc'].includes(cls.status || '') && !datedLessons.some(lesson=>lesson.classId===cls.id&&lesson.date===dateStringForWeekDay(dayIndex)&&timeSlots.find(slot=>slot.id===lesson.timeSlotId)?.timeRange===entry.time)) return [];
          const coverAssignment = cls.coverAssignments?.find(assignment =>
            assignment.sessionNum === entry.session && assignment.dateStr === dateStringForWeekDay(dayIndex)
          );
          const isPrimary = isPrimaryTeacherForClass(cls);
          if (!isPrimary && coverAssignment?.teacherId !== currentTeacher?.id) return [];
          return [{
            cls,
            session: entry.session,
            material: selectedWeekMaterial(cls, entry.session, dateStringForWeekDay(dayIndex)),
            coverAssignment,
            sessionDate: dateStringForWeekDay(dayIndex)
          }];
        })
    ))
  })).filter(row=>row.days.some(day=>day.length>0));
  const selectedClassSchedule = selectedClass ? scheduleEntriesForClass(selectedClass) : [];
  const selectedClassMaterial = selectedClass
    ? selectedWeekMaterial(selectedClass, selectedSessionNum, selectedSessionDate || fromDate)
    : undefined;
  const selectedDetail=selectedClass ? teachingSessionDetails(selectedClass,selectedSessionNum,selectedSessionDate,selectedClassSchedule.find(entry=>entry.session===selectedSessionNum)?.time || '',datedLessons,timeSlots,new Date()) : undefined;
  const selectedLesson=selectedDetail?.lesson;
  const checkoutFacts={checkinAt:selectedLesson?.checkinAt || selectedDetail?.active?.checkinAt,checkoutAt:selectedLesson?.checkoutAt || selectedDetail?.active?.checkoutAt,status:selectedLesson?.status};
  const reviewUnlocked=canReviewSession(checkoutFacts) && !businessStatus.saving;
  const completionWarning=sessionCompletionWarning({...checkoutFacts,sessionDate:selectedSessionDate,timeSlot:selectedClassSchedule.find(entry=>entry.session===selectedSessionNum)?.time || ''},new Date());
  useEffect(()=>{
    if(!selectedClassId)return;
    setClassLiveStatus(canReviewSession(checkoutFacts) ? 'DA_HOAN_THANH' : checkoutFacts.checkinAt ? 'DANG_HOC' : 'CHUA_DIEN_RA');
  },[selectedClassId,selectedSessionDate,reviewUnlocked,checkoutFacts.checkinAt]);
  const selectedStudentIds=selectedLesson?.feedbackProgress?.studentIds ?? selectedClass?.studentIds ?? [];
  const selectedSubjectKey = selectedClass
    ? subjects.find(subject => subject.code === selectedClass.subject)?.code ||
      selectedClass.subject
    : '';

  const selectedClassCoverAssignment = selectedClass?.coverAssignments?.find(assignment =>
    assignment.sessionNum === selectedSessionNum && assignment.dateStr === selectedSessionDate
  );
  const incompleteCompletedSessions = () => teacherClasses.flatMap(cls => scheduleEntriesForClass(cls).flatMap(entry => {
      const sessionDate = dateStringForWeekDay(entry.dayIndex);
      const coverAssignment = cls.coverAssignments?.find(assignment =>
        assignment.sessionNum === entry.session && assignment.dateStr === sessionDate
      );
      if ((!isPrimaryTeacherForClass(cls) && coverAssignment?.teacherId !== currentTeacher?.id) ||
        (cls.startDate && sessionDate < cls.startDate) || (cls.endDate && sessionDate > cls.endDate)) return [];
      const detail = teachingSessionDetails(cls, entry.session, sessionDate, entry.time, datedLessons, timeSlots, new Date());
      const completed = Boolean(detail.lesson?.checkoutAt || detail.active?.checkoutAt ||
        ['DA_HOC', 'HOAN_THANH'].includes(detail.lesson?.status || '') || detail.active?.status === 'Đã hoàn thành');
      if (!completed || ['NGHI_HOC', 'HUY'].includes(detail.lesson?.status || '') || detail.active?.status === 'Nghỉ có phép') return [];

      const studentIds = detail.lesson?.feedbackProgress?.studentIds ?? cls.studentIds;
      const total = detail.lesson?.feedbackProgress?.total ?? studentIds.length;
      if (total === 0) return [];
      const feedbackCount = studentIds.filter(id => detail.active?.feedback?.[id]?.trim()).length;
      const completedFeedback = Math.max(detail.lesson?.feedbackProgress?.completed ?? 0, feedbackCount);
      return completedFeedback < total ? [{ cls, session: entry.session, sessionDate }] : [];
    }));
  const hasIncompleteCompletedSessionsBeforeWeek = (targetFrom: string) => {
    const unresolvedHistoricalLesson = datedLessons.some(lesson => {
      if (lesson.date >= targetFrom || (lesson.coverTeacherId || lesson.primaryTeacherId) !== currentTeacher?.id ||
        ['NGHI_HOC', 'HUY'].includes(lesson.status || '') ||
        !(lesson.checkoutAt || ['DA_HOC', 'HOAN_THANH', 'DA_HOC_CU', 'DAY_THAY_CU'].includes(lesson.status || ''))) return false;
      const progress = lesson.feedbackProgress;
      return Boolean(progress && progress.total > 0 && progress.completed < progress.total);
    });
    return unresolvedHistoricalLesson || (targetFrom > fromDate && incompleteCompletedSessions().length > 0);
  };
  const canNavigateScheduleToWeek = (targetFrom: string) => {
    if (isTeacherAccount && targetFrom > fromDate && hasIncompleteCompletedSessionsBeforeWeek(targetFrom)) {
      showToast('Vui lòng hoàn thành nhận xét cho các ca đã học trước khi chuyển sang tuần tiếp theo.', 'warning');
      return false;
    }
    return true;
  };
  const shiftScheduleWeek = (offset: number) => {
    const start = new Date(`${fromDate}T00:00:00`);
    start.setDate(start.getDate() + offset * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    const toInputDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const nextFrom = toInputDate(start);
    const nextTo = toInputDate(end);
    if (!canNavigateScheduleToWeek(nextFrom)) return;
    setFromDate(nextFrom);
    setToDate(nextTo);
  };

  if (isTeacherAccount && !ownTeacher) {
    return <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
      Chưa có hồ sơ giáo viên liên kết với tài khoản này. Vui lòng liên hệ quản trị viên.
    </div>;
  }

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold text-slate-800">Lịch Giảng Dạy &amp; Lớp Của Tôi</h1>
            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-xs font-mono">
              Giáo viên: {currentUser.name} ({currentUser.id})
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
          Chọn ca dạy để xem thông tin lớp và học liệu; nhấn “Vào lớp” để mở phòng học.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={contactOperations}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl border border-slate-200 shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <span>Liên hệ vận hành</span>
          </button>
        </div>
      </div>

      {/* Bộ lọc thời gian gọn: năm học và khoảng ngày */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-2xs">

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-600">Khoảng thời gian</span>
          <button type="button" onClick={() => shiftScheduleWeek(-1)} aria-label="Tuần trước" title="Tuần trước"
            className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-600 hover:bg-orange-50 hover:text-[#FF5C00]">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            aria-label="Từ ngày"
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={event => {
              if (!event.target.value) return;
              const week = teachingWeekForDate(new Date(`${event.target.value}T12:00:00`));
              if (!canNavigateScheduleToWeek(week.from)) return;
              setFromDate(week.from);
              setToDate(week.to);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-800"
          />
          <span className="text-slate-400">–</span>
          <input
            aria-label="Đến ngày"
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={event => {
              if (!event.target.value) return;
              const week = teachingWeekForDate(new Date(`${event.target.value}T12:00:00`));
              if (!canNavigateScheduleToWeek(week.from)) return;
              setFromDate(week.from);
              setToDate(week.to);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-800"
          />
          <button type="button" onClick={() => shiftScheduleWeek(1)} aria-label="Tuần kế tiếp" title="Tuần kế tiếp"
            className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-600 hover:bg-orange-50 hover:text-[#FF5C00]">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {!isTeacherAccount && (
          <label className="flex items-center gap-2">
            <span className="font-semibold text-slate-600">Giáo viên</span>
            <ReportSelect
              value={selectedTeacherId}
              onChange={event => setSelectedTeacherId(event.target.value)}
              className="max-w-56 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-800"
            >
              {teachers.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
            </ReportSelect>
          </label>
        )}
      </div>

      {/* Thanh chú thích trạng thái ca */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col lg:flex-row items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600">
          <span className="font-bold text-slate-700">Trạng thái ca:</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> Chưa học / Sắp tới
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-purple-400" /> Đã hoàn thành
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#D9A62E]" /> Nghỉ học / Nghỉ có phép / Tạm dừng
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-purple-700" /> Dạy thay (Cover)
          </span>
        </div>

      </div>

      {/* ================= BẢNG LỊCH DẠY CHI TIẾT (TIMETABLE GRID) ================= */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs min-w-[1100px]">
            <thead>
              <tr className="bg-slate-800 text-white font-medium text-center">
                <th className="p-3 w-32 border-r border-slate-700 bg-slate-900 font-bold">Khung giờ</th>
                  {weekDates.map((date, index) => <th key={index} className={`p-3 border-r border-slate-700 w-1/7 ${index === 6 ? 'bg-slate-700/60' : ''}`}>
                    {weekDayNames[index]}<br /><span className={`text-[11px] font-normal ${index === 6 ? 'text-orange-200 font-bold' : 'text-slate-300'}`}>({date.toLocaleDateString('vi-VN')})</span>
                  </th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {teacherScheduleRows.length ? teacherScheduleRows.map(row => (
                <tr key={row.time} className="min-h-32">
                  <td className="p-3 text-center font-bold bg-slate-50 border-r border-slate-200 text-slate-700">
                    <div className="text-xs">{row.time}</div>
                    <div className="text-[10px] text-slate-400 font-normal mt-0.5">(GMT+7)</div>
                  </td>
                  {row.days.map((sessions, dayIndex) => <td key={dayIndex} className="min-w-32 p-2 border-r border-slate-200 align-top bg-slate-50/20">
                    <div className="space-y-2">
                      {sessions.map(({ cls, session, material, coverAssignment, sessionDate }) => {
                        const detail=teachingSessionDetails(cls,session,sessionDate,row.time,datedLessons,timeSlots,new Date());
                        const paused=Boolean(cls.paused && !detail.lesson && sessionDate>=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'}));
                        const resting=detail.lifecycleStatus==='NGHI_HOC' || paused || detail.active?.status==='Nghỉ có phép';
                        const completed=detail.lifecycleStatus==='DA_HOC' || detail.lifecycleStatus==='CHUA_HOAN_TAT' || Boolean(detail.lesson?.checkoutAt || detail.active?.checkoutAt || detail.active?.status==='Đã hoàn thành');
                        const completedClass='border-purple-200 bg-purple-50/80 hover:border-purple-400 hover:bg-purple-100';
                        const upcomingClass='border-emerald-200 bg-emerald-50/70 hover:border-emerald-400 hover:bg-emerald-100';
                        return <button disabled={resting} aria-disabled={resting} key={`${cls.id}-${session}-${sessionDate}`} type="button" onClick={() => handleOpenClassModal(cls, session, sessionDate)} className={`w-full rounded-xl border p-2.5 text-left transition-colors ${resting ? 'border-[#E8C96D] bg-[#FFF3CC] cursor-default' : coverAssignment ? 'border-purple-300 bg-purple-100/80 hover:border-purple-500 hover:bg-purple-200' : completed ? completedClass : upcomingClass}`}>
                        <div className="flex items-center justify-between gap-1">
                          <span className={`font-bold text-[11px] ${resting ? 'text-[#805C16]' : coverAssignment ? 'text-purple-900' : completed ? 'text-purple-900' : 'text-emerald-900'}`}>{cls.code}</span>
                          <div className="flex items-center gap-1">
                            <span className={`rounded bg-white/80 px-1.5 py-0.5 text-[9px] font-semibold ${completed || coverAssignment ? 'text-purple-800' : 'text-emerald-700'}`}>Buổi {session}</span>
                            {coverAssignment && <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[9px] font-bold text-purple-800">Dạy thay</span>}
                          </div>
                        </div>
                        <div className="mt-1 text-[10px] text-slate-600">{cls.name}</div>
                        {resting && <span className="mt-1.5 inline-flex rounded border border-[#E8C96D] bg-[#FFE8A3] px-1.5 py-0.5 text-[10px] font-semibold text-[#805C16]">{detail.lesson?.pausedByClass ? lessonPauseLabel(detail.lesson, incidents) : paused ? 'Tạm dừng lớp · ' + pauseReasonName(cls.pauseReason, incidents, cls.pauseCategoryId) : detail.active?.status==='Nghỉ có phép' ? 'Nghỉ có phép' : 'Nghỉ học'}</span>}
                        {coverAssignment && <div className="mt-1 text-[10px] font-semibold text-purple-800">{coverAssignment.teacherName}</div>}
                        {!resting && <div className="mt-1.5 line-clamp-2 text-[11px] font-medium text-slate-800">{material?.title}</div>}
                        {!resting && (() => {
                          const detail=teachingSessionDetails(cls,session,sessionDate,row.time,datedLessons,timeSlots,new Date());
                          const ids=detail.lesson?.feedbackProgress?.studentIds ?? cls.studentIds;
                          const total=detail.lesson?.feedbackProgress?.total ?? ids.length;
                          const completed=detail.lesson?.feedbackProgress?.completed ?? ids.filter(id=>detail.active?.feedback?.[id]?.trim()).length;
                          const done=total>0 && completed===total;
                          return <span title={completed+'/'+total+' học sinh đã được nhận xét'} className={`mt-1.5 inline-flex rounded px-1.5 py-0.5 text-[9px] font-medium ${done ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-50 text-amber-700'}`}>{done ? 'Đã nhận xét' : 'Chưa nhận xét'}</span>;
                        })()}

                      </button>;})}
                    </div>
                  </td>)}
                </tr>
              )) : <tr><td colSpan={8} className="p-10 text-center text-sm text-slate-500">Chưa có ca dạy trong lịch của giáo viên ở tuần này.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {/* ================= MODAL: THÔNG TIN LỚP HỌC (CHUẨN 100% GIAO DIỆN MẪU) ================= */}
      {selectedClass && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-2xl max-w-5xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
            {/* Header */}
            <div className="h-14 px-6 border-b border-slate-100 flex items-center justify-between flex-shrink-0 bg-white">
              <h2 className="text-base font-bold text-slate-800">Thông tin lớp học</h2>
              <button
                onClick={() => setSelectedClass(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 font-bold" />
              </button>
            </div>

            {/* Body 2 Cột */}
            <TeachingSessionDetails cls={selectedClass} session={selectedSessionNum} date={selectedSessionDate || fromDate} time={selectedClassSchedule.find(entry => entry.session === selectedSessionNum)?.time || ''}
              onSelect={(session, date) => handleOpenClassModal(selectedClass, session, date)}
              onEnter={handleEnterClassroom}
              enterDisabled={Boolean(selectedClassCoverAssignment && selectedClassCoverAssignment.teacherId !== currentTeacher?.id)}
              endControl={<button type="button" onClick={handleConfirmCompleteSession}
                disabled={!checkoutFacts.checkinAt || Boolean(checkoutFacts.checkoutAt) || businessStatus.saving || ['HUY','NGHI_HOC'].includes(checkoutFacts.status || '') || !can('Giáo viên Check-in / Check-out vào ca dạy') || Boolean(selectedClassCoverAssignment && selectedClassCoverAssignment.teacherId !== currentTeacher?.id)}
                title={checkoutFacts.checkoutAt ? 'Buổi học đã ghi nhận checkout' : !checkoutFacts.checkinAt ? 'Vào lớp để ghi nhận check-in trước khi kết thúc' : 'Ghi nhận checkout và mở nhận xét học sinh'}
                className="w-full mt-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 inline-flex justify-center items-center gap-2">
                <CheckCircle className="h-4 w-4" />{checkoutFacts.checkoutAt ? 'Đã kết thúc lớp' : businessStatus.saving ? 'Đang lưu...' : 'Kết thúc lớp'}
              </button>}>
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-8 text-xs font-bold">
                      <span className="text-slate-800 border-b-2 border-[#FF5C00] pb-2.5 -mb-3">
                        Danh sách Học viên ({selectedClass.studentIds.length} HS)
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${selectedDetail?.lifecycleStatus==='NGHI_HOC' ? 'border border-[#E8C96D] bg-[#FFE8A3] text-[#805C16]' : selectedDetail?.lifecycleStatus==='CHUA_HOC' ? 'bg-red-100 text-red-800' : selectedDetail?.lifecycleStatus==='CHUA_HOAN_TAT' ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-700'}`}>
                        Trạng thái: {selectedDetail && {CHUA_DIEN_RA:'Chưa diễn ra',CHUA_HOC:'Chưa học',DANG_HOC:'Đang học',CHUA_HOAN_TAT:'Đã học',DA_HOC:'Đã học',NGHI_HOC:'Nghỉ học'}[selectedDetail.lifecycleStatus]}
                      </span>
                      {completionWarning && <span className="text-[10px] font-normal text-orange-800">{completionWarning.replace('Chưa hoàn tất · ', '')}</span>}
                      <span className="text-xs text-slate-500">Nhận xét: {selectedLesson?.feedbackProgress?.completed ?? selectedStudentIds.filter(id=>selectedClass.activeSessions?.[selectedSessionNum]?.feedback?.[id]?.trim()).length}/{selectedStudentIds.length}</span>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="text-slate-400 font-semibold border-b border-slate-100 text-[11px]">
                          <th className="pb-2">Học viên</th>
                          <th className="pb-2">Mã Học Sinh</th>
                          <th className="pb-2 text-center">Điểm danh</th>
                          <th className="pb-2 text-right">Nhận xét buổi học</th>
                        </tr>
                      </thead>
                      <PaginatedTableBody className="divide-y divide-slate-100">
                        {selectedStudentIds.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-4 text-center text-slate-400">
                              Lớp chưa được ghép học sinh nào.
                            </td>
                          </tr>
                        ) : (
                          selectedStudentIds.map(sid => {
                            const studentItem = students.find(s => s.id === sid);
                            const studentDisplayName = studentItem ? studentItem.name : sid;
                            const studentLevel = studentItem?.registrations?.find(registration => registration.subject === selectedClass.subject)?.level
                              || studentItem?.level || selectedClass.level;
                            const studentLevelName = levels.find(level => level.code === studentLevel || level.id === studentLevel)?.name || 'Chưa xác định';
                            const studentGradeLevel = `${studentItem?.grade || selectedClass.grade} - Trình độ ${studentLevelName}`;

                            return (
                              <tr key={sid} data-sort-time={recordSortTime(studentItem)}>
                                <td className="py-3">
                                  <div className="font-bold text-slate-800">
                                    {studentDisplayName}
                                  </div>
                                  <div className="text-[11px] text-slate-400">{studentGradeLevel}</div>
                                </td>
                                <td className="py-3 font-mono text-slate-600 font-medium">{sid}</td>
                                <td className="py-3 text-center">
                                  <ReportSelect disabled={classLiveStatus === 'CHUA_DIEN_RA'} value={selectedClass.activeSessions?.[selectedSessionNum]?.attendance?.[sid] || ''}
                                    onChange={event => { const value=event.target.value as 'present'|'late'|'absent';
                                      if (!requirePermission('Giáo viên Check-in / Check-out vào ca dạy')) return;
                                      setClasses(previous=>previous.map(cls=>{const active=cls.activeSessions?.[selectedSessionNum];
                                        return cls.id===selectedClass.id && active ? {...cls,activeSessions:{...cls.activeSessions,[selectedSessionNum]:{...active,attendance:{...active.attendance,[sid]:value}}}} : cls;
                                      }));
                                    }} className="px-2 py-1 rounded border border-slate-200 bg-white text-slate-700 text-xs font-medium focus:border-[#FF5C00]">
                                    <option value="" disabled>Chưa điểm danh</option>
                                    <option value="present">Có mặt</option>
                                    <option value="late">Đi muộn</option>
                                    <option value="absent">Vắng mặt</option>
                                  </ReportSelect>
                                </td>
                                <td className="py-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenReview(sid, studentDisplayName)}
                                    disabled={!reviewUnlocked}
                                    title={!reviewUnlocked ? 'Nhận xét mở sau khi đã ghi nhận checkout.' : undefined}
                                    className="px-3 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#FF5C00] font-bold text-xs border border-orange-200 transition-colors inline-flex items-center gap-1 cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200 disabled:cursor-not-allowed"
                                  >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    <span>{selectedClass.activeSessions?.[selectedSessionNum]?.feedback?.[sid]?.trim() ? 'Sửa nhận xét' : 'Nhận xét'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </PaginatedTableBody>
                    </table>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                    <div className="text-slate-400 italic">
                      * Đến giờ kết thúc, hệ thống tự ghi checkout và mở nhận xét. Muốn kết thúc sớm, bấm Kết thúc lớp.
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={contactOperations}
                        className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Liên hệ vận hành</span>
                      </button>

                    </div>
                  </div>
                </div>
            </TeachingSessionDetails>
          </div>
        </div>
      )}

      {/* ================= MODAL: NHẬN XÉT HỌC SINH ================= */}
      {isReviewModalOpen && (
        <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-xl space-y-4">
            <h3 className="font-bold text-lg">Nhận xét buổi học — {reviewStudentName}</h3>
            <p className="text-sm text-slate-500">Giáo viên nhập nhận xét sau checkout; cần nhận xét đủ học sinh để tính công.</p>
            <label htmlFor="lesson-review" className="block text-sm font-semibold text-slate-700">Nội dung nhận xét <span className="text-red-600" aria-hidden="true">*</span></label>
            <textarea id="lesson-review" required className="w-full border rounded-xl p-3 min-h-48" value={reviewText} onChange={e=>setReviewText(e.target.value)} placeholder="Nhập nhận xét cho học sinh..." />
            <div className="flex justify-end gap-3"><button onClick={()=>setIsReviewModalOpen(false)}>Đóng</button><button className="bg-orange-500 text-white rounded-lg px-4 py-2" onClick={handleSaveReview}>Lưu nhận xét</button></div>
          </div>
        </div>
      )}

      {/* ================= CHATBOT TRÒN TRÒN Ở PHÍA BÊN PHẢI (MÀU CAM, THIẾT KẾ ĐẸP, KHÔNG NHẤP NHÁY) ================= */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end">
        {/* Nút tròn nổi phía bên phải */}
        {!isKnowledgeBotOpen && (
          <button
            type="button"
            onClick={() => {if(requirePermission(chatPermission))setIsKnowledgeBotOpen(true);}}
            className="group relative w-14 h-14 rounded-full bg-gradient-to-tr from-[#E05200] via-[#FF5C00] to-amber-500 text-white shadow-xl shadow-orange-500/30 hover:shadow-2xl hover:shadow-orange-500/40 flex flex-col items-center justify-center cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border-2 border-white ring-4 ring-orange-200/70"
            title="Bot chat AI tra cứu tài liệu tri thức"
          >
            {/* Chấm trạng thái Online (Tĩnh, không nhấp nháy theo yêu cầu) */}
            <span className="w-3 h-3 rounded-full bg-emerald-500 absolute top-0 right-0 ring-2 ring-white" />
            
            <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <rect width="16" height="12" x="4" y="8" rx="3" />
              <circle cx="9" cy="13" r="1.2" fill="currentColor" />
              <circle cx="15" cy="13" r="1.2" fill="currentColor" />
              <path d="M12 4v4" />
              <path d="M2 14h2" />
              <path d="M20 14h2" />
            </svg>
            <span className="text-[9px] font-black tracking-wider text-orange-50 leading-none mt-0.5">AI</span>
            
            {/* Tooltip hiển thị khi hover */}
            <span className="absolute right-16 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none shadow-xl border border-slate-700">
              Bot chat AI
            </span>
          </button>
        )}

        {/* Khung Chat nổi ghim sát mép phải khi mở */}
        {isKnowledgeBotOpen && (
          <div style={{ width: chatSize.width, height: chatSize.height }} className="relative max-w-[calc(100vw-3rem)] max-h-[calc(100dvh-3rem)] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden font-infer animate-in fade-in slide-in-from-bottom-4">
            <button
              type="button"
              aria-label="Kéo góc trên bên trái để thay đổi kích thước khung chat; dùng phím mũi tên để điều chỉnh"
              title="Kéo để thay đổi kích thước khung chat"
              onPointerDown={handleChatResize}
              onKeyDown={event => {
                const changes: Record<string, [number, number]> = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] };
                const change = changes[event.key];
                if (!change) return;
                event.preventDefault();
                const bounds = event.currentTarget.parentElement!.getBoundingClientRect();
                resizeChat(bounds.width + change[0], bounds.height + change[1]);
              }}
              className="absolute top-0 left-0 z-10 flex h-6 w-6 touch-none cursor-nwse-resize items-center justify-center rounded-tl-2xl text-white/80 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white focus-visible:-outline-offset-2"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 10V3h7M3 3l9 9" /></svg>
            </button>
            {/* Header Bot màu cam hiện đại, tinh tế */}
            <div className="p-3.5 border-b border-orange-600/30 bg-gradient-to-r from-[#E05200] via-[#FF5C00] to-orange-500 text-white flex items-center justify-between flex-shrink-0 shadow-sm">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-white/20 border border-white/30 flex items-center justify-center text-white flex-shrink-0">
                  <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect width="16" height="12" x="4" y="8" rx="3" />
                    <circle cx="9" cy="13" r="1" fill="currentColor" />
                    <circle cx="15" cy="13" r="1" fill="currentColor" />
                    <path d="M12 4v4" />
                  </svg>
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="font-bold text-xs text-white">Bot chat AI</h3>
                  </div>
                  <p className="text-[10px] text-orange-100">
                    Tra cứu trong tài liệu tri thức
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={knowledgeChat.isBusy}
                  onClick={()=>void handleClearChat()}
                  className="px-2 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white font-semibold text-[10px] flex items-center gap-1 cursor-pointer transition-colors"
                  title="Xóa đoạn chat làm mới"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Xóa chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsKnowledgeBotOpen(false)}
                  className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/30 flex items-center justify-center text-white cursor-pointer font-bold text-xs transition-colors"
                  title="Đóng bot, giữ lịch sử câu hỏi"
                  aria-label="Đóng bot, giữ lịch sử câu hỏi"
                >
                  ✕
                </button>
              </div>
            </div>

            <GeminiConnectionStatus />
            <ChatHistoryControls chat={knowledgeChat} onSelect={()=>setChatInput('')} />
            {/* Quick Questions Chips */}
            <div className="p-2.5 bg-slate-50 border-b border-slate-200 flex-shrink-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Gợi ý câu hỏi nhanh:
              </div>
              <div className="flex flex-wrap gap-1">
                {quickQuestions.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={knowledgeChat.isBusy}
                    onClick={() => handleSendQuestion(q)}
                    className="px-2 py-0.5 text-[10px] rounded-md bg-white hover:bg-orange-50 text-slate-700 hover:text-[#FF5C00] border border-slate-200 hover:border-orange-300 transition-colors text-left cursor-pointer truncate max-w-full"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <TeacherChatThread turns={knowledgeChat.turns} greeting={ragBotConfig.welcomeGreeting}
              isBusy={knowledgeChat.isBusy} isAnswering={knowledgeChat.isAnswering} hasOlder={knowledgeChat.hasOlderTurns}
              onOlder={()=>void knowledgeChat.olderTurns()} onAskAgain={turn=>{if(requirePermission(chatPermission))void knowledgeChat.send(turn.noidung,turn.macauhoi);}} />

            {/* Input Bar */}
            <form
              onSubmit={e => {
                e.preventDefault();
                handleSendQuestion();
              }}
              className="p-2.5 border-t border-slate-200 bg-white flex items-center gap-2 flex-shrink-0"
            >
              <input
                type="text"
                maxLength={8000}
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                placeholder="Đặt câu hỏi trong phạm vi tài liệu tri thức..."
                className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-orange-400 focus:border-orange-400 font-medium"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || knowledgeChat.isBusy}
                className="px-3.5 py-1.5 bg-[#FF5C00] hover:bg-[#E05200] disabled:opacity-40 text-white font-bold text-xs rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                Gửi
              </button>
            </form>
          </div>
        )}


        {contactModalOpen && (
          <div className="workspace-ui fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/40 p-4 text-slate-800 backdrop-blur-xs">
            <div role="dialog" aria-modal="true" aria-labelledby="contact-modal-title" className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
                    <Phone className="h-4 w-4" />
                  </span>
                  <h2 id="contact-modal-title" className="text-sm font-bold text-slate-800">Hướng dẫn liên hệ Vận hành</h2>
                </div>
                <button type="button" onClick={() => setContactModalOpen(false)} aria-label="Đóng" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-3 px-5 py-4 text-xs leading-relaxed text-slate-600">
                <p className="font-semibold text-slate-800">
                  Khi gặp sự cố (mất điện, mất mạng, thiết bị lỗi) hoặc cần xin nghỉ / đổi ca đột xuất:
                </p>
                <div className="rounded-xl border border-orange-100 bg-orange-50/60 p-3.5 space-y-2 text-slate-700">
                  <p className="flex items-start gap-2">
                    <span className="font-bold text-orange-600">1.</span>
                    <span>Gọi hotline Vận hành hoặc nhắn tin nhóm Zalo điều phối của VUIHOC đã được cung cấp.</span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="font-bold text-orange-600">2.</span>
                    <span>Cung cấp: <strong>Mã lớp</strong>, <strong>Ngày & giờ ca dạy</strong>, <strong>Tình huống</strong> kèm ảnh minh chứng (nếu có).</span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="font-bold text-orange-600">3.</span>
                    <span>Vận hành sẽ tiếp nhận, điều phối giáo viên dạy thay hoặc hoãn ca và cập nhật lên hệ thống.</span>
                  </p>
                </div>
                <p className="text-[11px] text-slate-400 italic">
                  * Nếu chưa có số hotline, thầy/cô vui lòng liên hệ Trưởng bộ môn phụ trách lớp. Mở bảng này chưa gửi yêu cầu tự động.
                </p>
              </div>
              <div className="flex justify-end border-t border-slate-100 bg-slate-50/60 px-5 py-3">
                <button type="button" onClick={() => setContactModalOpen(false)} className="rounded-xl bg-[#FF5C00] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#E05200] cursor-pointer">
                  Đã hiểu
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
