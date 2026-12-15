import { useModuleSection } from '../hooks/useModuleSection';
import { confirmAction } from '../components/ConfirmAction';
import { materialRowUpdateTime } from '../lib/materialOrder';
import { orderRecords, recordSortTime } from '../lib/listOrder';
import { matchesSearch } from '../lib/textSearch';
import { classStatusLabel, effectiveClassStatus, materialClassStatusLabel } from '../lib/classStatus';
import { ProfileExcelImport } from '../components/ProfileExcelImport';
import {DashboardFilterNotice} from '../components/DashboardFilterNotice';
import {matchesDashboardSelection} from '../lib/dashboardNavigation';
import {classPauseReasons,pauseReasonKey,resumeClassUpdates} from '../lib/classPause';
import { readRoomLinkFile } from '../lib/roomLinkImport';
import { ReportSelect } from '../components/ReportSelect';
import { canAssignClassMaterials } from '../lib/classMaterialEligibility';
import { recentMaterialChanges, type RecentMaterialChange } from '../lib/recentMaterialChanges';
import { RecentMaterialResults } from '../components/RecentMaterialResults';
import { PeriodToolbar } from '../components/PeriodToolbar';
import { workbenchRange } from '../lib/workbenchTime';
import { reportToday } from '../lib/customReports';
import { RowActionMenu } from '../components/RowActionMenu';
import { classEndDate, CLASS_DURATION_CODE, type ClassDurationCatalog } from '../lib/classDuration';
import { useBusinessValue, removeStudentRegistration } from '../lib/businessPersistence';
import { useSaveConfirmation } from '../hooks/useSaveConfirmation';
import {classEditUpdates,classHasVacancy,canKeepAssignedTeacher,studentsNeedingClassValidation,studentsNeedingScheduleValidation,nextClassTeacherSelection} from '../lib/classEditing';
import {studentSlotAssignment} from '../lib/profileEditing';
import { studentRegistrations, studentRegistrationRows, studentForSubject, studentHistoryForSubject, studentScheduleConflict, studentRegistrationDeleteIssue } from '../lib/studentRegistrations';
import { waitForBusinessSave } from '../lib/businessPersistence';
import { canTeachClassModel, isTeachingModelParent } from '../lib/teachingModelGroups';
import { EmptyState } from '../components/EmptyState';
import { PaginatedTableBody, PaginatedList } from '../components/Pagination';
import { usePermissions } from '../hooks/usePermissions';
import { ClassDetailsModal } from '../components/ClassDetailsModal';
import { MultiSelectColumnFilter, CheckboxFilterOptions, type FilterOption } from '../components/MultiSelectColumnFilter';
import { createPortal } from 'react-dom';
import { StudentSchedulePicker } from '../components/StudentSchedulePicker';
import { ClassSuggestions } from '../components/ClassSuggestions';
import { ColumnFilter } from '../components/ColumnFilter';
import { schedulesOverlap } from '../lib/workflow';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { FilterDrawer } from '../components/FilterDrawer';
import { StudentRecord, StudentSubjectRegistration, ClassItem } from '../types';
import {
  Users,
  Presentation,
  BookOpen,
  UserPlus,
  PlusCircle,
  FolderKanban,
  FileSpreadsheet,
  Download,
  Pencil,
  Trash2,
  Video,
  X,
  CheckCircle,
  PhoneCall,
  Phone,
  Eye,
  Clock,
  ArrowDownWideNarrow,
  ArrowRight,
  Search,
  Calendar,
  Check,
  Sparkles,
  Zap,
  AlertTriangle,
  Filter,
  ChevronDown
} from 'lucide-react';

type TeachingWeek = { month: string; label: string; start: Date; end: Date };

const formatTeachingDate = (date: Date) =>
  `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;

const teachingWeekForDate = (date: Date): TeachingWeek => {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekdayOffset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - weekdayOffset);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const firstOfMonth = new Date(start.getFullYear(), start.getMonth(), 1);
  const firstMonday = new Date(firstOfMonth);
  firstMonday.setDate(firstMonday.getDate() + ((8 - firstMonday.getDay()) % 7));
  const weekNumber = Math.floor((start.getTime() - firstMonday.getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1;
  return {
    month: `${String(start.getMonth() + 1).padStart(2, '0')}/${start.getFullYear()}`,
    label: `Tuần ${weekNumber}: Từ ngày ${formatTeachingDate(start)} đến ngày ${formatTeachingDate(end)}`,
    start,
    end
  };
};

const teachingWeeksForMonth = (month: string): TeachingWeek[] => {
  const [monthNumber, year] = month.split('/').map(Number);
  if (!monthNumber || !year) return [];
  const firstOfMonth = new Date(year, monthNumber - 1, 1);
  const lastOfMonth = new Date(year, monthNumber, 0);
  const firstMonday = new Date(firstOfMonth);
  firstMonday.setDate(firstMonday.getDate() + ((8 - firstMonday.getDay()) % 7));
  const weeks: TeachingWeek[] = [];
  for (const monday = firstMonday; monday <= lastOfMonth; monday.setDate(monday.getDate() + 7)) {
    weeks.push(teachingWeekForDate(monday));
  }
  return weeks;
};

const monthFromTeachingWeek = (week: string) => {
  const date = week.match(/Từ ngày \d{2}\/\d{2}\/(\d{4})/);
  const month = week.match(/Từ ngày \d{2}\/(\d{2})\//);
  return date && month ? `${month[1]}/${date[1]}` : '';
};

const sortTeachingWeekLabels = (weeks: string[]) => Array.from(new Set(weeks)).sort((a, b) => {
  const dateA = a.match(/Từ ngày (\d{2})\/(\d{2})\/(\d{4})/);
  const dateB = b.match(/Từ ngày (\d{2})\/(\d{2})\/(\d{4})/);
  if (!dateA || !dateB) return a.localeCompare(b);
  return new Date(Number(dateA[3]), Number(dateA[2]) - 1, Number(dateA[1])).getTime() -
    new Date(Number(dateB[3]), Number(dateB[2]) - 1, Number(dateB[1])).getTime();
});

const shiftTeachingWeek = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset * 7);
  return teachingWeekForDate(date);
};

const INITIAL_TEACHING_WEEK = teachingWeekForDate(new Date());

export const Module4_StudentsClasses: React.FC = () => {
  const {dashboardSelection}=useApp();
  const [dashboardFilter,setDashboardFilter]=useState(()=>dashboardSelection?.module===4?dashboardSelection:null);
  const {confirmSave,isSavingChanges}=useSaveConfirmation('business');
  const { can, requirePermission } = usePermissions();
  const {
    students: studentProfiles,
    classes,
    setClasses,
    teachers,
    timeSlots,
    subjects, levels, models, teachingCategories, incidents,
    addStudent,
    updateStudent,
    deleteStudent,
    addClass,
    updateClass,
    deleteClass,
    batchAssignMaterials,
    batchImportRoomLinks,
    showToast
  } = useApp();

  const students = useMemo(() => studentRegistrationRows(studentProfiles,true), [studentProfiles]);

  const [activeTab, setActiveTab] = useModuleSection<'students' | 'classes' | 'materials'>(4, dashboardFilter?.tab||'students');
  useEffect(() => { if (dashboardFilter && dashboardFilter.tab !== activeTab) setDashboardFilter(null); }, [activeTab, dashboardFilter]);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [pauseClassIds, setPauseClassIds] = useState<string[]>([]);
  const [pauseReason, setPauseReason] = useState('');
  const [pauseNote, setPauseNote] = useState('');
  const pauseReasons = classPauseReasons(incidents,true);
  const openPause = (items: ClassItem[]) => {
    const reason = items.length === 1 && items[0].pauseReason && items[0].pauseCategoryId ? pauseReasonKey(items[0].pauseCategoryId,items[0].pauseReason) : '';
    setPauseClassIds(items.map(item => item.id));
    setPauseReason(pauseReasons.some(entry => entry.key === reason) ? reason : '');
    setPauseNote(items.length === 1 ? items[0].pauseNote || (reason && !pauseReasons.some(entry => entry.key === reason) ? reason : '') : '');
  };
  const savePause = async () => {
    const reason = pauseReasons.find(entry => entry.key === pauseReason);
    if (!reason || !requirePermission('Tạo, sửa, xóa lớp và cập nhật link phòng học')) return;
    if(!reason.isScheduledBreak && reason.creditCoeff===undefined){showToast('Loại sự cố chưa được cấu hình hệ số công. Vui lòng kiểm tra danh mục.', 'warning');return;}
    const ids = new Set(pauseClassIds);
    setClasses(previous => previous.map(item => ids.has(item.id) && !['Dừng lớp', 'Đã kết thúc'].includes(item.status || '') ? {...item, paused:true, pauseReason:reason.id, pauseCategoryId:reason.categoryId, pauseNote:pauseNote.trim() || null} : item));
    try { await waitForBusinessSave(); setPauseClassIds([]); showToast('Đã lưu lý do tạm dừng.', 'success'); } catch(error) { showToast(error instanceof Error ? error.message : 'Không lưu được lý do tạm dừng. Vui lòng thử lại.', 'error'); }
  };
  const [viewingClassId, setViewingClassId] = useState<string | null>(null);
  const viewingClass = classes.find(item => item.id === viewingClassId);
  const [isStudentFilterOpen, setIsStudentFilterOpen] = useState(false);
  const [isClassFilterOpen, setIsClassFilterOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ type: 'student' | 'class'; id: string; name: string } | {type:'registration';id:string;name:string;subject:string} | null>(null);
  const handleConfirmDelete = async () => {
    if (!pendingDelete || isSavingChanges) return;
    if (pendingDelete.type === 'registration') {
      if (!requirePermission('Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy')) return;
      const student = students.find(item => item.id === pendingDelete.id);
      const issue = student ? studentRegistrationDeleteIssue(student, pendingDelete.subject, classes) : 'Học sinh không còn tồn tại. Hãy tải lại dữ liệu.';
      if (issue) { showToast(issue, 'warning'); return; }
      try {
        await removeStudentRegistration(pendingDelete.id, pendingDelete.subject);
        setPendingDelete(null);
        showToast('Đã xóa đăng ký môn. Hồ sơ học sinh và các môn khác được giữ nguyên.', 'success');
      } catch (error) { showToast((error as Error).message || 'Không thể xóa đăng ký môn.', 'error'); }
      return;
    }
    if (pendingDelete.type === 'student') deleteStudent(pendingDelete.id);
    else if (!await deleteClass(pendingDelete.id)) return;
    setPendingDelete(null);
  };

  const activeSubjects = subjects.filter(item => item.status);
  const activeLevels = levels.filter(item => item.status);
  const activeModels = models.filter(item => item.status && !isTeachingModelParent(item.code));
  const gradeOptions = Array.from(new Map(teachingCategories.filter(item => item.status !== false).flatMap(item => item.options).map(option => [option.id, option])).values());
  const subjectName = (code: string) => subjects.find(item => item.code === code)?.name || code;
  const levelName = (code: string) => levels.find(item => item.code === code)?.name || code;
  const gradeName = (id: string) => teachingCategories.flatMap(item => item.options).find(item => item.id === id)?.label || id;
  const assignedClass = (student?: StudentRecord | null) => student ? classes.find(item => item.subject === student.subject && item.studentIds.includes(student.id) && !['Dừng lớp', 'Đã kết thúc'].includes(item.status || '')) : undefined;
  const statusColor = (status: StudentRecord['status']) => status === 'Đang học' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : status === 'Chờ xếp lớp' ? 'bg-amber-50 text-amber-700 border-amber-200' : status === 'Bảo lưu' ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-500 border-slate-200';
  const studentClassInfo = (student?: StudentRecord | null, compact = false) => {
    const item = assignedClass(student);
    if (!item) return <span className="text-slate-400">Chưa xếp lớp</span>;
    return <div className={compact ? 'space-y-1' : 'rounded-xl border border-orange-200 bg-orange-50/50 p-3 space-y-2'}>
      {!compact && <h4 className="font-semibold text-[#FF5C00]">Thông tin lớp học</h4>}
      <div><span className="block font-mono text-[10px] font-semibold text-[#FF5C00]">{item.code}</span><span className="font-semibold text-slate-800">{item.name}</span></div>
      <span className="inline-block rounded bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-[#FF5C00]">{item.model}</span>
      {!compact && <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600"><p>Giáo viên: <strong>{item.teacherName || 'Chưa phân công'}</strong></p><p>Sĩ số: <strong>{item.studentIds.length}/{item.maxStudents}</strong></p><p>Trình độ: <strong>{levelName(item.level)}</strong></p><p>Bắt đầu: <strong>{item.startDate ? new Date(`${item.startDate}T00:00:00`).toLocaleDateString('vi-VN') : 'Chưa đặt'}</strong></p><p className="sm:col-span-2">Lịch học: <strong>{item.schedule || 'Chưa có lịch'}</strong></p></div>}
    </div>;
  };
  const [stdCodeFilter, setStdCodeFilter] = useState<string[]>([]);
  const [stdNameFilter, setStdNameFilter] = useState<string[]>([]);
  const [stdClassFilter, setStdClassFilter] = useState<string[]>([]);
  const [stdSlotFilter, setStdSlotFilter] = useState<string[]>([]);
  const [stdModelFilter, setStdModelFilter] = useState<string[]>([]);
  const [stdCategoryFilter, setStdCategoryFilter] = useState<string[]>([]);
  // Student Filter state
  const [stdSearch, setStdSearch] = useState('');
  const [stdGradeFilter, setStdGradeFilter] = useState<string[]>([]);
  const [stdSubjectFilter, setStdSubjectFilter] = useState<string[]>([]);
  const [stdLevelFilter, setStdLevelFilter] = useState<string[]>([]);
  const [stdStatusFilter, setStdStatusFilter] = useState<string[]>([]);

  // Class Filter state
  const [clsSearch, setClsSearch] = useState('');
  type ClassFilterKey = 'code' | 'name' | 'category' | 'grade' | 'subject' | 'model' | 'level' | 'schedule' | 'occupancy' | 'status' | 'teacher';
  const [clsFilters, setClsFilters] = useState<Partial<Record<ClassFilterKey, string[]>>>({});
  const classCategoryId = (item: ClassItem) => item.categoryId || teachingCategories.find(category => category.options.some(option => option.id === item.grade))?.id || 'UNSPECIFIED';
  const classCategoryName = (item: ClassItem) => teachingCategories.find(category => category.id === classCategoryId(item))?.name || 'Chưa phân loại';
  const classStatuses: NonNullable<ClassItem['status']>[] = ['Chờ khai giảng', 'Đang học', 'Dừng lớp', 'Đã kết thúc'];
  const classFieldValues = (item: ClassItem): Record<ClassFilterKey, string[]> => ({
    code: [item.code], name: [item.name], category: [classCategoryId(item)], grade: [item.grade], subject: [item.subject], model: [item.model], level: [item.level],
    schedule: item.schedule ? item.schedule.split(',').map(slot => slot.trim()).filter(Boolean) : ['UNSCHEDULED'],
    occupancy: [item.studentIds.length + '/' + item.maxStudents, item.studentIds.length >= item.maxStudents ? 'FULL' : 'AVAILABLE', ...(item.studentIds.length === 0 ? ['EMPTY'] : [])],
    status: [classStatusLabel(item)], teacher: [item.teacherId || item.teacherName || 'UNASSIGNED']
  });
  const classFilterOptions = (key: ClassFilterKey): FilterOption[] => {
    const stored = classes.flatMap(item => classFieldValues(item)[key]).map(value => ({ value, label: value }));
    const catalog: FilterOption[] = key === 'category' ? teachingCategories.map(item => ({value:item.id,label:item.name})) : key === 'grade' ? gradeOptions.map(item => ({value:item.id,label:item.label})) : key === 'subject' ? subjects.map(item => ({value:item.code,label:item.name})) : key === 'model' ? models.map(item => ({value:item.code,label:item.name})) : key === 'level' ? levels.map(item => ({value:item.code,label:item.name})) : key === 'status' ? [...classStatuses.map(value => ({value:classStatusLabel({status:value}),label:classStatusLabel({status:value})})), {value:'Tạm dừng tạm thời',label:'Tạm dừng tạm thời'}] : key === 'occupancy' ? [{value:'EMPTY',label:'Chưa có học sinh'},{value:'AVAILABLE',label:'Còn chỗ'},{value:'FULL',label:'Đủ sĩ số'}] : key === 'teacher' ? teachers.map(item => ({value:item.id,label:item.name})) : [];
    const result = Array.from(new Map([...stored, ...catalog, {value:'UNSPECIFIED',label:'Chưa phân loại'}, {value:'UNSCHEDULED',label:'Chưa có lịch'}, {value:'UNASSIGNED',label:'Chưa phân công'}].filter(option => stored.some(item => item.value === option.value) || catalog.some(item => item.value === option.value)).map(option => [option.value, option])).values());
    return key==='grade' && clsFilters.category?.length ? result.filter(option=>teachingCategories.some(category=>clsFilters.category!.includes(category.id)&&category.options.some(grade=>grade.id===option.value))) : result;
  };
  const setClassFilter = (key: ClassFilterKey, values: string[]) => setClsFilters(prev => ({...prev,[key]:values,...(key==='category'?{grade:[]}: {})}));
  const classColumn = (label: string, key: ClassFilterKey) => <MultiSelectColumnFilter label={label} values={clsFilters[key] || []} options={classFilterOptions(key)} onChange={values => setClassFilter(key, values)} />;

  const studentGradeOptions = teachingCategories.filter(category=>!stdCategoryFilter.length||stdCategoryFilter.includes(category.id)).flatMap(category=>category.options);
  const uniqueStudentOptions = (rows:FilterOption[])=>Array.from(new Map(rows.map(row=>[row.value,row])).values());
  const studentColumns = [
    {label:'Mã học sinh',values:stdCodeFilter,onChange:setStdCodeFilter,options:uniqueStudentOptions(students.map(s=>({value:s.id,label:s.id})))},
    {label:'Tên học sinh',values:stdNameFilter,onChange:setStdNameFilter,options:uniqueStudentOptions(students.map(s=>({value:s.name,label:s.name})))},
    {label:'Cấp học / lớp dạy',values:stdCategoryFilter,onChange:(values:string[])=>{setStdCategoryFilter(values);setStdGradeFilter([]);},options:teachingCategories.map(category=>({value:category.id,label:category.name}))},
    {label:'Khối',values:stdGradeFilter,onChange:setStdGradeFilter,options:uniqueStudentOptions(studentGradeOptions.map(item=>({value:item.id,label:item.label})))},
    {label:'Lớp',values:stdClassFilter,onChange:setStdClassFilter,options:[{value:'UNASSIGNED',label:'Chưa xếp lớp'},...classes.map(item=>({value:item.code,label:item.code+' · '+item.name}))]},
    {label:'Môn',values:stdSubjectFilter,onChange:setStdSubjectFilter,options:subjects.map(item=>({value:item.code,label:item.name}))},
    {label:'Trình độ',values:stdLevelFilter,onChange:setStdLevelFilter,options:levels.map(item=>({value:item.code,label:item.name}))},
    {label:'Mô hình',values:stdModelFilter,onChange:setStdModelFilter,options:uniqueStudentOptions([...models.map(item=>({value:item.code,label:item.name})),...students.map(item=>({value:item.model,label:item.model}))])},
    {label:'Khung giờ học',values:stdSlotFilter,onChange:setStdSlotFilter,options:timeSlots.map(item=>({value:item.timeRange,label:item.name+' · '+item.timeRange}))},
    {label:'Trạng thái',values:stdStatusFilter,onChange:setStdStatusFilter,options:['Chưa đăng ký học','Chờ xếp lớp','Đang học','Bảo lưu','Đã thôi học'].map(value=>({value,label:value}))},
  ];

  const filteredStudents = useMemo(() => {
    return students.filter(s => {
      if(dashboardFilter?.tab==='students'&&!matchesDashboardSelection(dashboardFilter,s.id))return false;
      const matchSearch = stdSearch === '' || 
        s.name.toLowerCase().includes(stdSearch.toLowerCase()) || 
        s.id.toLowerCase().includes(stdSearch.toLowerCase()) || 
        (s.fatherPhone && s.fatherPhone.includes(stdSearch)) ||
        (s.motherPhone && s.motherPhone.includes(stdSearch));
      return matchSearch &&
        (!stdCategoryFilter.length || teachingCategories.some(category=>stdCategoryFilter.includes(category.id)&&category.options.some(option=>option.id===s.grade))) &&
        (!stdGradeFilter.length || stdGradeFilter.includes(s.grade)) &&
        (!stdSubjectFilter.length || stdSubjectFilter.includes(s.subject)) &&
        (!stdLevelFilter.length || stdLevelFilter.includes(s.level)) &&
        (!stdStatusFilter.length || stdStatusFilter.includes(s.subject?s.status:'Chưa đăng ký học')) &&
        (!stdCodeFilter.length || stdCodeFilter.includes(s.id)) &&
        (!stdNameFilter.length || stdNameFilter.includes(s.name)) &&
        (!stdClassFilter.length || stdClassFilter.includes(assignedClass(s)?.code || 'UNASSIGNED')) &&
        (!stdSlotFilter.length || stdSlotFilter.some(time=>s.scheduleSlots.some(slot=>slot.includes('('+time+')')))) &&
        (!stdModelFilter.length || stdModelFilter.includes(s.model));
    });
  }, [students, classes, teachingCategories, stdCategoryFilter, stdSearch, stdGradeFilter, stdSubjectFilter, stdLevelFilter, stdStatusFilter, stdCodeFilter, stdNameFilter, stdClassFilter, stdSlotFilter, stdModelFilter, dashboardFilter]);

  const resetStudentFilters = () => {
    setStdCodeFilter([]); setStdNameFilter([]); setStdClassFilter([]); setStdSlotFilter([]); setStdModelFilter([]); setStdLevelFilter([]);
    setStdGradeFilter([]); setStdSubjectFilter([]); setStdStatusFilter([]);
    setStdSearch(''); setStdCategoryFilter([]);
  };

  const filteredClasses = useMemo(() => classes.filter(item => {
    if(dashboardFilter?.tab==='classes'&&!matchesDashboardSelection(dashboardFilter,item.id))return false;
    const search = clsSearch.trim().toLowerCase();
    if (search && ![item.code, item.name, item.teacherName].some(value => value.toLowerCase().includes(search))) return false;
    const fields = classFieldValues(item);
    return (Object.entries(clsFilters) as [ClassFilterKey, string[]][]).every(([key, selected]) => !selected.length || selected.some(value => fields[key].includes(value)));
  }), [classes, clsSearch, clsFilters, teachingCategories, dashboardFilter]);

  const selectableClasses = filteredClasses.filter(item => !['Dừng lớp', 'Đã kết thúc'].includes(item.status || ''));
  const selectedClasses = selectableClasses.filter(item => selectedClassIds.includes(item.id));
  const allClassesSelected = selectableClasses.length > 0 && selectedClasses.length === selectableClasses.length;
  const bulkPauseClasses = async (paused: boolean) => {
    if (!requirePermission('Tạo, sửa, xóa lớp và cập nhật link phòng học')) return;
    if (paused) { openPause(selectedClasses); return; }
    const ids = new Set(selectedClasses.filter(item => Boolean(item.paused) !== paused).map(item => item.id));
    if (!ids.size) return;
    setClasses(previous => previous.map(item => ids.has(item.id) && !['Dừng lớp', 'Đã kết thúc'].includes(item.status || '') ? { ...item, ...resumeClassUpdates(item) } : item));
    try {
      await waitForBusinessSave();
      setSelectedClassIds([]);
      showToast(`Đã tiếp tục lịch của ${ids.size} lớp từ hôm nay.`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không lưu được. Vui lòng thử lại.', 'error');
    }
  };

  // Student Modal state
  const studentSavePending = useRef(false);
  const [isStudentModalOpen, setIsStudentModalOpen] = useState(false);
  const [isAddingSubject, setIsAddingSubject] = useState(false);
  const [viewingDetailStudent, setViewingDetailStudent] = useState<StudentRecord | null>(null);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [stdName, setStdName] = useState('');
  const [stdGrade, setStdGrade] = useState('');
  const [stdCategory, setStdCategory] = useState('');
  const studentFormCategories = teachingCategories.filter(category => category.status !== false || category.id === stdCategory);
  const studentFormCategory = teachingCategories.find(category => category.id === stdCategory);
  const studentFormGrades = studentFormCategory?.options.filter(option =>
    !studentFormCategory.options.some(child => child.parentId === option.id)
  ) || [];
  const [stdSubject, setStdSubject] = useState('');
  const [stdFatherName, setStdFatherName] = useState('');
  const [stdFatherPhone, setStdFatherPhone] = useState('');
  const [stdMotherName, setStdMotherName] = useState('');
  const [stdMotherPhone, setStdMotherPhone] = useState('');
  const [stdModel, setStdModel] = useState('');
  const [stdLevel, setStdLevel] = useState('');
  const [stdStatus, setStdStatus] = useState<StudentRecord['status']>('Chờ xếp lớp');
  const [stdSlots, setStdSlots] = useState<string[]>([]);
  const [stdDrafts, setStdDrafts] = useState<StudentSubjectRegistration[]>([]);

  const activeTimeSlots = timeSlots.filter(slot => slot.status);
  const savedStudentSlotClass = (key:string) => {
    const saved=editingSubjectProfile?.scheduleSlots.some(slot=>slot.replace(/\s/g,'')===key.replace(/\s/g,''));
    return saved&&editingStudentId?studentSlotAssignment(editingStudentId,stdSubject,key,classes):undefined;
  };

  const otherSubjectOccupiedSlots = useMemo(() => {
    const map: Record<string, string> = {};
    const days = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    const otherRegs = stdDrafts.filter(item => item.subject && item.subject !== stdSubject && item.status !== 'Đã thôi học');
    const otherClasses = editingStudentId
      ? classes.filter(item => item.subject !== stdSubject && !['Dừng lớp', 'Đã kết thúc'].includes(item.status || '') && item.studentIds.includes(editingStudentId))
      : [];
    for (const slot of activeTimeSlots) {
      for (const day of days) {
        const key = `${day} (${slot.timeRange})`;
        const matchedReg = otherRegs.find(reg => reg.scheduleSlots.some(s => schedulesOverlap(key, s)));
        if (matchedReg) {
          map[key] = subjectName(matchedReg.subject);
          continue;
        }
        const matchedCls = otherClasses.find(cls => cls.schedule && schedulesOverlap(key, cls.schedule));
        if (matchedCls) {
          map[key] = subjectName(matchedCls.subject);
        }
      }
    }
    return map;
  }, [stdDrafts, stdSubject, editingStudentId, classes, activeTimeSlots, subjects]);

  const handleToggleSingleSlot = (day: string, range: string) => {
    const key = day + ' (' + range + ')';
    const occupied=savedStudentSlotClass(key);
    if(stdSlots.includes(key)&&occupied){showToast(`Ca ${key} đang gắn với lớp ${occupied.code}. Dừng lớp trước khi bỏ ca này.`,'warning');return;}
    if(!stdSlots.includes(key) && otherSubjectOccupiedSlots[key]){showToast(`Khung giờ ${key} đã có lịch ở ${otherSubjectOccupiedSlots[key]}.`,'warning');return;}
    setStdSlots(prev => prev.includes(key) ? prev.filter(slot => slot !== key) : [...prev, key]);
  };
  const handleRemoveSlotChip = (key: string) => {
    const occupied=savedStudentSlotClass(key);
    if(occupied){showToast(`Ca ${key} đang gắn với lớp ${occupied.code}. Dừng lớp trước khi bỏ ca này.`,'warning');return;}
    setStdSlots(prev => prev.filter(slot => slot !== key));
  };
  const handleClearAllSlots = () => {
    const retained=stdSlots.filter(slot=>savedStudentSlotClass(slot));
    setStdSlots(retained);
    if(retained.length)showToast('Đã bỏ các ca chưa gắn lớp. Ca đang có lớp được giữ lại; cần dừng lớp trước khi bỏ.','warning');
  };

  // Class Modal state
  const [isClassModalOpen, setIsClassModalOpen] = useState(false);
  const [savingClass, setSavingClass] = useState(false);
  const [classSaveError, setClassSaveError] = useState('');
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  useEffect(() => { setClassSaveError(''); }, [isClassModalOpen, editingClassId]);
  const [clsCode, setClsCode] = useState('');
  const [clsSchoolYear, setClsSchoolYear] = useState(() => reportToday().slice(0,4));
  const [clsCategory, setClsCategory] = useState('');
  const [clsStatus, setClsStatus] = useState<NonNullable<ClassItem['status']>>('Chờ khai giảng');
  const [clsName, setClsName] = useState('');
  const [clsGrade, setClsGrade] = useState('');
  const [clsSubject, setClsSubject] = useState('');
  const [clsLevel, setClsLevel] = useState('');
  const [clsModel, setClsModel] = useState('');
  const [clsRoomLink, setClsRoomLink] = useState('');
  const [clsSchedule, setClsSchedule] = useState('');
  const [clsStartDate, setClsStartDate] = useState('');
  const [clsDurationId,setClsDurationId]=useState('');
  const [clsCustomEndDate,setClsCustomEndDate]=useState('');
  const [durationCatalogs]=useBusinessValue<ClassDurationCatalog[]>('custom_catalogs');
  const durationCatalog=durationCatalogs.find(row=>row.code===CLASS_DURATION_CODE);
  const durationEntries=durationCatalog?.entries||[];
  const selectedDuration=durationEntries.find(row=>row.id===clsDurationId);
  const [isReenrolling,setIsReenrolling]=useState(false);
  const [clsTeacher, setClsTeacher] = useState('');
  const [newestClassTeachersFirst, setNewestClassTeachersFirst] = useState(false);
  const [clsSelectedStudentIds, setClsSelectedStudentIds] = useState<string[]>([]);
  const [classStudentSearch, setClassStudentSearch] = useState('');
  useEffect(() => { setClassStudentSearch(''); }, [isClassModalOpen, editingClassId]);
  const editingClass = classes.find(item=>item.id===editingClassId);
  const showClassWaitingStudents = !editingClassId || Boolean(editingClass && classHasVacancy(editingClass));
  const classWaitingStudents = students.filter(student => student.subject===clsSubject && student.status==='Chờ xếp lớp' && !assignedClass(student) && (!editingClassId || (student.grade===editingClass?.grade && student.model===editingClass?.model && student.level===editingClass?.level)));
  const visibleClassStudents = orderRecords((!editingClassId ? students.filter(student => student.subject === clsSubject && (clsSelectedStudentIds.includes(student.id) || (student.status === 'Chờ xếp lớp' && !assignedClass(student)))) : classWaitingStudents).filter(student => matchesSearch(classStudentSearch, student.name, student.id)), 'newest', recordSortTime);

  useEffect(() => {
    if (isClassModalOpen && !editingClassId) setClsCode(generateClassCode(clsSubject, clsLevel));
  }, [isClassModalOpen, editingClassId, clsSubject, clsGrade, clsLevel, clsModel, clsSchoolYear, classes, subjects, levels]);

  // Lọc chỉ những GIÁO VIÊN HỢP LỆ cho lớp học theo: Môn học, Khối lớp, Trạng thái và Trùng lịch
  const eligibleTeachersForClass = useMemo(() => {
    const requestedSlots = Array.from(
      clsSchedule.matchAll(/T([2-7])\s*\(([^)]+)\)|(CN|Chủ nhật)\s*\(([^)]+)\)/gi),
      match => ({
        dayIndex: match[3] ? 6 : Number(match[1]) - 2,
        timeRange: (match[2] || match[4] || '').replace(/\s/g, '')
      })
    );
    const editingClass = classes.find(item => item.id === editingClassId);
    const originalSlots = editingClass ? new Set(Array.from(
      editingClass.schedule.matchAll(/T([2-7])\s*\(([^)]+)\)|(CN|Chủ nhật)\s*\(([^)]+)\)/gi),
      match => `${match[3] ? 6 : Number(match[1]) - 2}|${(match[2] || match[4] || '').replace(/\s/g, '')}`
    )) : new Set<string>();
    return teachers.filter(t => {
      if(canKeepAssignedTeacher(editingClass,{subject:clsSubject,grade:clsGrade,model:clsModel,schedule:clsSchedule},t.id))return true;
      // 1. Phải dạy đúng môn học của lớp
      if (t.subject !== clsSubject) return false;

      // 2. Phải phụ trách đúng khối lớp của lớp học
      if (!t.grades || !t.grades.includes(clsGrade)) return false;

      // 3. Trạng thái giảng dạy phải sẵn sàng (không tạm ngưng)
      if (t.status === 'TAM_NGUNG') return false;

      // 3.5. Kiểm tra mô hình lớp (1-1 hoặc 1-n)
      if (!canTeachClassModel(t.models,clsModel)) {
        return false;
      }

      // Mỗi ca của lớp phải nằm trong lịch rảnh đã đăng ký của giáo viên.
      // Khi sửa lớp, ca đang thuộc chính giáo viên đó có thể đã được đánh dấu bận.
      if (!requestedSlots.length || !requestedSlots.every(entry => {
        const slot = timeSlots.find(item => item.status && item.timeRange.replace(/\s/g, '') === entry.timeRange);
        if (!slot) return false;
        const availability = t.schedule?.[slot.code] || t.schedule?.[slot.id];
        const state = availability?.[entry.dayIndex];
        const isOwnExistingSlot = editingClass && editingClass.teacherId === t.id &&
          originalSlots.has(`${entry.dayIndex}|${entry.timeRange}`);
        return state === 'free' || (isOwnExistingSlot && state === 'busy');
      })) return false;

      // 4. Kiểm tra xung đột lịch với các lớp khác mà giáo viên này đang dạy
      if (clsSchedule) {
        const otherClasses = classes.filter(
          c => c.id !== editingClassId && c.status !== 'Đã kết thúc' && c.status !== 'Dừng lớp' &&
               c.teacherId === t.id
        );

        const hasScheduleConflict = otherClasses.some(oc => {
          if (!oc.schedule) return false;
          return schedulesOverlap(clsSchedule, oc.schedule);
        });

        if (hasScheduleConflict) return false;
      }

      return true;
    }).sort((a, b) => (newestClassTeachersFirst ? 0 : b.freeSlots - a.freeSlots) || (recordSortTime(b) ?? -Infinity) - (recordSortTime(a) ?? -Infinity) || 0);
  }, [teachers, classes, timeSlots, clsSubject, clsGrade, clsModel, clsSchedule, editingClassId, newestClassTeachersFirst]);
  const recommendedClassTeacher = [...eligibleTeachersForClass].sort((a, b) => b.freeSlots - a.freeSlots)[0];

  // Tự động kiểm tra tính hợp lệ của giáo viên khi thay đổi môn, khối hoặc lịch học
  useEffect(() => {
    if (!isClassModalOpen) return;
    const isCurrentValid = eligibleTeachersForClass.some(t => t.id === clsTeacher);
    if (!isCurrentValid) {
      setClsTeacher(nextClassTeacherSelection(clsTeacher,eligibleTeachersForClass.map(teacher=>teacher.id),Boolean(editingClassId)));
    }
  }, [eligibleTeachersForClass, isClassModalOpen, clsTeacher, editingClassId]);

  // Material Batch Modal state
  const [isBatchMaterialModalOpen, setIsBatchMaterialModalOpen] = useState(false);
  const [batchMonth, setBatchMonth] = useState(INITIAL_TEACHING_WEEK.month);
  const [batchWeek, setBatchWeek] = useState(INITIAL_TEACHING_WEEK.label);
  const [batchSubject, setBatchSubject] = useState('');
  const [batchCategoryId, setBatchCategoryId] = useState('');
  const [batchGradeIds, setBatchGradeIds] = useState<string[]>([]);
  const [batchLevelIds, setBatchLevelIds] = useState<string[]>([]);
  const [batchB1Title, setBatchB1Title] = useState('');
  const [batchB1Slide, setBatchB1Slide] = useState('');
  const [batchB1Lms, setBatchB1Lms] = useState('');
  const [batchB2Title, setBatchB2Title] = useState('');
  const [batchB2Slide, setBatchB2Slide] = useState('');
  const [batchB2Lms, setBatchB2Lms] = useState('');
  const [batchSelectedClassIds, setBatchSelectedClassIds] = useState<string[]>([]);
  type MaterialFilterKey = 'code' | 'name' | 'subject' | 'gradeSubject' | 'category' | 'grade' | 'level' | 'model' | 'status' | 'materialStatus' | 'lessonOne' | 'lessonTwo';
  const [materialFilters, setMaterialFilters] = useState<Partial<Record<MaterialFilterKey, string[]>>>({});
  const [isMaterialFilterOpen, setIsMaterialFilterOpen] = useState(false);
  const [materialRange,setMaterialRange]=useState(()=>dashboardFilter?.range||workbenchRange(reportToday(),'week'));
  const [recentMaterials, setRecentMaterials] = useState<RecentMaterialChange[]>([]);
  const [showRecentMaterials, setShowRecentMaterials] = useState(false);
  const [recentMaterialWeek, setRecentMaterialWeek] = useState('');
  const [materialSort, setMaterialSort] = useState<'newest' | 'oldest'>('newest');
  const [materialUpdateTimes, setMaterialUpdateTimes] = useState<Record<string, number>>({});
  const [isBatchGradeDropdownOpen, setIsBatchGradeDropdownOpen] = useState(false);
  const [isBatchLevelDropdownOpen, setIsBatchLevelDropdownOpen] = useState(false);
  const [isBatchClassDropdownOpen, setIsBatchClassDropdownOpen] = useState(false);
  const batchGradeDropdownRef = useRef<HTMLDivElement>(null);
  const batchLevelDropdownRef = useRef<HTMLDivElement>(null);
  const batchClassDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isBatchMaterialModalOpen) {
      setIsBatchGradeDropdownOpen(false);
      setIsBatchLevelDropdownOpen(false);
      setIsBatchClassDropdownOpen(false);
      return;
    }
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!batchGradeDropdownRef.current?.contains(target)) setIsBatchGradeDropdownOpen(false);
      if (!batchLevelDropdownRef.current?.contains(target)) setIsBatchLevelDropdownOpen(false);
      if (!batchClassDropdownRef.current?.contains(target)) setIsBatchClassDropdownOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setIsBatchGradeDropdownOpen(false);
      setIsBatchLevelDropdownOpen(false);
      setIsBatchClassDropdownOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isBatchMaterialModalOpen]);
  const [materialDetails, setMaterialDetails] = useState<{ item: ClassItem; month: string; week: string; materials: ClassItem['materials'] } | null>(null);
  const [editingMaterialClassId, setEditingMaterialClassId] = useState<string | null>(null);
  const [pendingMaterialDelete, setPendingMaterialDelete] = useState<{ item: ClassItem; month: string; week: string } | null>(null);
  const [deletingMaterials,setDeletingMaterials]=useState(false);

  // Import Room Excel Modal state
  const [roomImportFile, setRoomImportFile] = useState<File | null>(null);
  const [roomImportBusy, setRoomImportBusy] = useState(false);
  const [isImportRoomModalOpen, setIsImportRoomModalOpen] = useState(false);

  const materialMonths = useMemo(() => Array.from(new Set(
    classes.flatMap(item => (item.materials || []).map(material => material.month)).filter(Boolean)
  )).sort((a, b) => {
    const [monthA, yearA] = a.split('/').map(Number);
    const [monthB, yearB] = b.split('/').map(Number);
    return yearB - yearA || monthB - monthA;
  }), [classes]);

  const batchMonths = Array.from(new Set([
    ...Array.from({ length: 25 }, (_, index) => {
      const date = new Date();
      date.setDate(1);
      date.setMonth(date.getMonth() + index - 12);
      return `${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
    }),
    ...materialMonths
  ])).sort((a, b) => {
    const [monthA, yearA] = a.split('/').map(Number);
    const [monthB, yearB] = b.split('/').map(Number);
    return yearA - yearB || monthA - monthB;
  });
  const weeksForMonth = (month: string) => sortTeachingWeekLabels([
    ...teachingWeeksForMonth(month).map(week => week.label),
    ...classes.flatMap(item => (item.materials || [])
      .filter(material => material.month === month)
      .map(material => material.week))
  ]);
  const weeksForBatchMonth = weeksForMonth(batchMonth);

  const activeTeachingCategories = teachingCategories.filter(category => category.status !== false);
  const materialFilterOptions: Record<MaterialFilterKey, FilterOption[]> = {
    code: Array.from(new Set(classes.map(item => item.code))).map(value => ({ value, label: value })),
    name: Array.from(new Set(classes.map(item => item.name))).map(value => ({ value, label: value })),
    subject: subjects.map(item => ({ value: item.code, label: item.name })),
    gradeSubject: Array.from(new Set(classes.map(item => `${item.grade} / ${item.subject}`))).map(value => ({ value, label: `${gradeName(value.split(' / ')[0])} / ${subjectName(value.split(' / ')[1])}` })),
    category: activeTeachingCategories.map(item => ({ value: item.id, label: item.name })),
    grade: gradeOptions.map(item => ({ value: item.id, label: item.label })),
    level: levels.map(item => ({ value: item.code, label: item.name })),
    model: models.map(item => ({ value: item.code, label: item.name })),
    status: classStatuses.map(value => ({ value, label: value === 'Đã kết thúc' ? 'Dừng lớp · Đã kết thúc / Hết hạn' : value })),
    materialStatus: [{ value: 'assigned', label: 'Đã có học liệu' }, { value: 'missing', label: 'Chưa có học liệu' }],
    lessonOne: Array.from(new Set(classes.flatMap(item => item.materials || []).filter(material => material.session === 1).map(material => material.title).filter(Boolean))).map(value => ({ value, label: value })),
    lessonTwo: Array.from(new Set(classes.flatMap(item => item.materials || []).filter(material => material.session === 2).map(material => material.title).filter(Boolean))).map(value => ({ value, label: value }))
  };
  const setMaterialFilter = (key: MaterialFilterKey, values: string[]) => {
    setMaterialFilters(previous => ({ ...previous, [key]: values }));
  };
  const materialColumnFilter = (label: string, key: MaterialFilterKey) => (
    <MultiSelectColumnFilter
      label={label}
      values={materialFilters[key] || []}
      options={materialFilterOptions[key]}
      onChange={values => setMaterialFilter(key, values)}
    />
  );
  const activeMaterialFilterCount =
    Object.values(materialFilters).filter(values => values?.length).length;

  const materialRowsForView = useMemo(() => classes.flatMap(item => {
    const allMaterials = item.materials || [];
    const groupMap = new Map<string, ClassItem['materials']>();
    allMaterials.forEach(material => {
      const key = `${material.month}\u0000${material.week}`;
      groupMap.set(key, [...(groupMap.get(key) || []), material]);
    });
    const groups = Array.from(groupMap, ([key, materials]) => {
      const [month, week] = key.split('\u0000');
      return { month, week, materials, start: teachingWeekForDate(new Date(
        Number(week.match(/Từ ngày \d{2}\/\d{2}\/(\d{4})/)?.[1] || '2000'),
        Number(week.match(/Từ ngày \d{2}\/(\d{2})\//)?.[1] || '1') - 1,
        Number(week.match(/Từ ngày (\d{2})\//)?.[1] || '1')
      )).start };
    }).sort((a, b) => b.start.getTime() - a.start.getTime());
    const selectedGroups = groups.filter(group => {
      const dates=group.week.match(/Từ ngày (\d{2})\/(\d{2})\/(\d{4}) đến ngày (\d{2})\/(\d{2})\/(\d{4})/);
      if (!dates) return !materialRange.start && !materialRange.end;
      const start=`${dates[3]}-${dates[2]}-${dates[1]}`,end=`${dates[6]}-${dates[5]}-${dates[4]}`;
      return (!materialRange.start || end>=materialRange.start) && (!materialRange.end || start<=materialRange.end);
    });
    return selectedGroups.length ? selectedGroups.map(group=>({item,...group})) : [{item,month:'',week:'',materials:[] as ClassItem['materials']}];
  }).filter(({ item, materials }) => {
      if(dashboardFilter?.tab==='materials'&&!matchesDashboardSelection(dashboardFilter,item.id))return false;
      const selected = (key: MaterialFilterKey) => materialFilters[key] || [];
      const categoryId = classCategoryId(item);
      const hasMaterials = materials.length > 0;
      const titleOne = materials.find(material => material.session === 1)?.title || '';
      const titleTwo = materials.find(material => material.session === 2)?.title || '';
      return (!selected('code').length || selected('code').includes(item.code)) &&
        (!selected('name').length || selected('name').includes(item.name)) &&
        (!selected('subject').length || selected('subject').includes(item.subject)) &&
        (!selected('gradeSubject').length || selected('gradeSubject').includes(`${item.grade} / ${item.subject}`)) &&
        (!selected('category').length || selected('category').includes(categoryId)) &&
        (!selected('grade').length || selected('grade').includes(item.grade)) &&
        (!selected('level').length || selected('level').includes(item.level)) &&
        (!selected('model').length || selected('model').includes(item.model)) &&
        (!selected('status').length || selected('status').includes(effectiveClassStatus(item))) &&
        (!selected('lessonOne').length || selected('lessonOne').includes(titleOne)) &&
        (!selected('lessonTwo').length || selected('lessonTwo').includes(titleTwo)) &&
        (!selected('materialStatus').length || selected('materialStatus').includes(hasMaterials ? 'assigned' : 'missing'));
  }).sort((a, b) => {
    const first = materialRowUpdateTime(a, materialUpdateTimes), second = materialRowUpdateTime(b, materialUpdateTimes);
    if (!first || !second) return first ? -1 : second ? 1 : a.item.code.localeCompare(b.item.code, 'vi');
    return materialSort === 'newest' ? second - first : first - second;
  }), [classes, materialFilters, materialRange, dashboardFilter, materialSort, materialUpdateTimes]);

  const batchMatchingClasses = useMemo(() => classes.filter(item =>
    Boolean(batchCategoryId) &&
    classCategoryId(item) === batchCategoryId &&
    batchGradeIds.includes(item.grade) &&
    batchLevelIds.includes(item.level) &&
    item.subject === batchSubject
  ), [classes, batchCategoryId, batchGradeIds, batchLevelIds, batchSubject]);
  const batchEligibleClasses = batchMatchingClasses.filter(item => canAssignClassMaterials(item));
  const batchExcludedReasons = [
    [batchMatchingClasses.filter(item => !['Chờ khai giảng', 'Đang học'].includes(item.status || '')).length, 'lớp không ở trạng thái Chờ khai giảng hoặc Đang học'],
    [batchMatchingClasses.filter(item => item.paused).length, 'lớp đang tạm dừng'],
    [batchMatchingClasses.filter(item => item.endDate && item.endDate < reportToday()).length, 'lớp đã hết hạn']
  ].filter(([count]) => Number(count) > 0).map(([count, reason]) => count + ' ' + reason).join('; ');

  // Helper auto class code
  const generateClassCode = (subject: string, level: string) => {
    const token = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^a-z0-9]/gi, '').toUpperCase();
    const sub = token(subjects.find(item => item.code === subject)?.abbr || subject);
    const lvl = token(levels.find(item => item.code === level)?.abbr || level);
    const prefix = [sub, lvl, clsSchoolYear.slice(-2), String(Number(clsSchoolYear) + 1).slice(-2)].join('_');
    const used = new Set(classes.map(item => item.code));
    let number = 1;
    while (used.has(prefix + '_' + String(number).padStart(2, '0'))) number++;
    return prefix + '_' + String(number).padStart(2, '0');
  };

  // Student CRUD
  const openCreateStudent = () => {
    if (!requirePermission("Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy")) return;
    setEditingStudentId(null);
    setIsReenrolling(false);
    setIsAddingSubject(false);
    setStdDrafts([]);
    setStdName('');
    setStdCategory('');
    setStdGrade('');
    setStdSubject(activeSubjects[0]?.code || '');
    setStdFatherName('');
    setStdFatherPhone('');
    setStdMotherName('');
    setStdMotherPhone('');
    setStdModel(activeModels[0]?.code || '');
    setStdLevel(activeLevels[0]?.code || '');
    setStdStatus('Chờ xếp lớp');
    setStdSlots([]);
    setIsStudentModalOpen(true);
  };

  const openEditStudent = (s: StudentRecord) => {
    if (!requirePermission("Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy")) return;
    setIsReenrolling(false);
    setEditingStudentId(s.id);
    setIsAddingSubject(false);
    setStdDrafts(studentRegistrations(s));
    setStdName(s.name);
    setStdGrade(s.grade);
    setStdCategory(teachingCategories.find(category => category.options.some(option => option.id === s.grade))?.id || '');
    setStdSubject(s.subject);
    setStdFatherName(s.fatherName ? s.fatherName.replace(' (Bố)', '') : '');
    setStdFatherPhone(s.fatherPhone || '');
    setStdMotherName(s.motherName ? s.motherName.replace(' (Mẹ)', '') : '');
    setStdMotherPhone(s.motherPhone || '');
    setStdModel(s.model);
    setStdLevel(s.level);
    setStdStatus(s.status);
    const existingSlots = s.scheduleSlots || [];
    setStdSlots(existingSlots);
    setIsStudentModalOpen(true);
  };

  const openReenrollment=(student:StudentRecord)=>{
    if(student.status!=='Đã thôi học')return;
    openEditStudent(student);setIsReenrolling(true);setStdStatus('Chờ xếp lớp');setStdSlots([]);
  };
  const availableAdditionalSubjects = (student: StudentRecord) => activeSubjects.filter(subject =>
    !studentRegistrations(student).some(registration => registration.subject === subject.code));
  const openAddSubject = (student: StudentRecord) => {
    if (!requirePermission('Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy')) return;
    const profile = studentProfiles.find(item => item.id === student.id) || student;
    const next = availableAdditionalSubjects(profile)[0];
    if (!next) { showToast('Học sinh đã đăng ký tất cả môn đang hoạt động.', 'info'); return; }
    openEditStudent(profile);
    setIsAddingSubject(true);
    setStdSubject(next.code);
    setStdLevel(activeLevels[0]?.code || '');
    setStdModel(activeModels[0]?.code || '');
    setStdStatus('Chờ xếp lớp');
    setStdSlots([]);
  };
  const editingProfile = studentProfiles.find(item=>item.id===editingStudentId);
  const editingSubjectProfile=editingProfile && studentForSubject(editingProfile,stdSubject);
  const studentStudyFieldsLocked=Boolean(!isReenrolling && editingSubjectProfile && (editingSubjectProfile.status!=='Chờ xếp lớp'||editingSubjectProfile.currentClassCode));
  const studentLockedSlots=Object.fromEntries(stdSlots.flatMap(slot=>{
    const cls=savedStudentSlotClass(slot);
    return cls?[[slot,cls.code]]:[];
  }));
  const studentGradeLocked=Boolean(editingProfile && studentRegistrations(editingProfile).some(row=>(row.status!=='Chờ xếp lớp'&&row.status!=='Đã thôi học')||row.currentClassCode));
  const formSubjectOptions = isAddingSubject && editingProfile ? availableAdditionalSubjects(editingProfile) : activeSubjects;

  const selectStudentSubject = (subject: string) => {
    const drafts = formRegistrations();
    setStdDrafts(drafts);
    const registration = drafts.find(item => item.subject === subject);
    setStdSubject(subject);
    setStdLevel(registration?.level || activeLevels[0]?.code || '');
    setStdModel(registration?.model || activeModels[0]?.code || '');
    setStdSlots(registration?.scheduleSlots || []);
    setStdStatus(registration?.status || 'Chờ xếp lớp');
  };

  const formRegistrations = (targetClass?: ClassItem): StudentSubjectRegistration[] => {
    const current = { ...stdDrafts.find(item=>item.subject===stdSubject), subject: stdSubject, registeredAt: stdDrafts.find(item=>item.subject===stdSubject)?.registeredAt,
      model: stdModel, level: stdLevel, scheduleSlots: stdSlots,
      status: targetClass ? 'Đang học' as const : stdStatus,
      currentClassCode: targetClass?.code || (stdStatus === 'Đang học' ? stdDrafts.find(item=>item.subject===stdSubject)?.currentClassCode || editingSubjectProfile?.currentClassCode : undefined) };
    return stdDrafts.some(item=>item.subject===stdSubject) ? stdDrafts.map(item=>item.subject===stdSubject?current:item) : [...stdDrafts,current];
  };

  const validateStudentForm = () => {
    const existing = editingSubjectProfile;
    const requiresContact=!editingProfile || Boolean(editingProfile.fatherPhone || editingProfile.motherPhone);
    if (!stdName.trim() || (requiresContact && !stdFatherPhone.trim() && !stdMotherPhone.trim())) { showToast('Nhập họ tên học sinh và ít nhất một số điện thoại phụ huynh.', 'error'); return false; }
    const valid = (activeSubjects.some(item => item.code === stdSubject) || existing?.subject === stdSubject) &&
      (activeLevels.some(item => item.code === stdLevel) || existing?.level === stdLevel) &&
      (activeModels.some(item => item.code === stdModel) || existing?.model === stdModel) &&
      (studentFormGrades.some(item => item.id === stdGrade) || (existing?.grade === stdGrade && studentFormCategory?.options.some(item => item.id === stdGrade)));
    if (!valid) { showToast('Vui lòng chọn khối, môn, trình độ và mô hình hợp lệ từ danh mục.', 'error'); return false; }
    return true;
  };
  const nextStudentId = () => {
    const used = new Set(students.map(item => item.id));
    const year = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Bangkok' }).format(new Date());
    let number = 1;
    while (used.has('HS-' + year + '-' + String(number).padStart(3, '0'))) number++;
    return 'HS-' + year + '-' + String(number).padStart(3, '0');
  };

  const handleSaveStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); if (studentSavePending.current) return;
    studentSavePending.current = true;
    try {
      if(isSavingChanges){e.preventDefault();return;}
      e.preventDefault();
      if (!requirePermission("Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy")) return;
      e.preventDefault();
      if (!validateStudentForm()) return;

      if ((!editingProfile || editingProfile.fatherPhone || editingProfile.motherPhone) && !stdFatherPhone.trim() && !stdMotherPhone.trim()) {
        showToast('Vui lòng nhập số điện thoại của ít nhất Bố hoặc Mẹ để liên hệ!', 'error');
        return;
      }

      const fatherFormatted = stdFatherPhone.trim() ? (stdFatherName ? `${stdFatherName.trim()} (Bố)` : 'Bố') : '';
      const motherFormatted = stdMotherPhone.trim() ? (stdMotherName ? `${stdMotherName.trim()} (Mẹ)` : 'Mẹ') : '';

      if (editingStudentId) {
        if (!updateStudent(editingStudentId, {
          name: stdName.trim(),
          grade: stdGrade,
          subject: stdSubject,
          model: stdModel,
          level: stdLevel,
          status: stdStatus,
          fatherName: fatherFormatted,
          fatherPhone: stdFatherPhone.trim(),
          motherName: motherFormatted,
          motherPhone: stdMotherPhone.trim(),
          registrations: formRegistrations(),
          scheduleSlots: stdSlots
        })) return;
      } else {
        const newStudent: StudentRecord = {
          id: nextStudentId(),
          name: stdName.trim(),
          grade: stdGrade,
          subject: stdSubject,
          model: stdModel,
          level: stdLevel,
          fatherName: fatherFormatted,
          fatherPhone: stdFatherPhone.trim(),
          motherName: motherFormatted,
          motherPhone: stdMotherPhone.trim(),
          registrations: formRegistrations(),
          scheduleSlots: stdSlots,
          status: stdStatus,
          currentClassCode: undefined
        };
        if (!addStudent(newStudent)) return;
        setEditingStudentId(newStudent.id);
      }
      await confirmSave(()=>setIsStudentModalOpen(false));
    } finally { studentSavePending.current = false; }
  };

  // Tìm danh sách lớp học phù hợp đang còn chỗ trống cho học sinh (Mô hình 1-n)
  const findMatchingClassesForStudent = (
    subject: string,
    grade: string,
    level: string,
    model: string
  ) => {
    return classes.filter(c => {
      const isSubMatch = c.subject === subject;
      const isGrdMatch = c.grade === grade;
      const isLvlMatch = c.level === level;
      const isMdlMatch = c.model === model;
      const hasAvailableSeat = c.studentIds.length < c.maxStudents && c.status !== 'Dừng lớp' && c.status !== 'Đã kết thúc';
      return isSubMatch && isGrdMatch && isLvlMatch && isMdlMatch && hasAvailableSeat;
    });
  };

  // Ghép ngay học sinh từ Form Modal vào lớp học có sẵn đang thiếu người
  const handleSaveAndAssignToClass = async (targetClass: ClassItem) => {
    if (studentSavePending.current) return;
    studentSavePending.current = true;
    try {
      if(isSavingChanges)return;
      if (!requirePermission("Ghép học sinh vào lớp (Kiểm soát chặn vượt trần)")) return;
      if (!validateStudentForm()) return;
      targetClass = classes.find(item => item.id === targetClass.id) || targetClass;
      if (editingStudentId && targetClass.studentIds.includes(editingStudentId)) { showToast('Học sinh đã có trong lớp này.', 'warning'); return; }
      if (editingStudentId && studentScheduleConflict(editingStudentId, targetClass, classes)) { showToast('Lịch lớp trùng với lớp môn khác của học sinh.', 'error'); return; }
      if (targetClass.studentIds.length >= targetClass.maxStudents) { showToast('Lớp đã đủ sĩ số. Vui lòng chọn lớp khác.', 'error'); return; }
      if (!stdName.trim()) {
        showToast('Vui lòng nhập họ tên học sinh!', 'error');
        return;
      }
      if (!stdFatherPhone.trim() && !stdMotherPhone.trim()) {
        showToast('Vui lòng nhập số điện thoại của ít nhất Bố hoặc Mẹ để liên hệ!', 'error');
        return;
      }

      const fatherFormatted = stdFatherPhone.trim() ? (stdFatherName ? `${stdFatherName.trim()} (Bố)` : 'Bố') : '';
      const motherFormatted = stdMotherPhone.trim() ? (stdMotherName ? `${stdMotherName.trim()} (Mẹ)` : 'Mẹ') : '';

      const studentIdToUse: string = editingStudentId || nextStudentId();
      const previousClass = assignedClass(editingSubjectProfile);
      if (editingStudentId) {
        classes.filter(item => item.id !== targetClass.id && item.subject === stdSubject && item.studentIds.includes(editingStudentId)).forEach(item => {
          updateClass(item.id, { studentIds: item.studentIds.filter(id => id !== editingStudentId) });
        });
        if (!updateStudent(editingStudentId, {
          name: stdName.trim(),
          grade: stdGrade,
          subject: stdSubject,
          model: stdModel,
          level: stdLevel,
          status: 'Đang học',
          currentClassCode: targetClass.code,
          fatherName: fatherFormatted,
          fatherPhone: stdFatherPhone.trim(),
          motherName: motherFormatted,
          motherPhone: stdMotherPhone.trim(),
          registrations: formRegistrations(targetClass),
          scheduleSlots: stdSlots
        })) return;
      } else {
        const newStudent: StudentRecord = {
          id: studentIdToUse,
          name: stdName.trim(),
          grade: stdGrade,
          subject: stdSubject,
          model: stdModel,
          level: stdLevel,
          fatherName: fatherFormatted,
          fatherPhone: stdFatherPhone.trim(),
          motherName: motherFormatted,
          motherPhone: stdMotherPhone.trim(),
          registrations: formRegistrations(targetClass),
          scheduleSlots: stdSlots,
          status: 'Đang học',
          currentClassCode: targetClass.code
        };
        if (!addStudent(newStudent)) return;
        setEditingStudentId(newStudent.id);
      }

      // Cập nhật học sinh vào lớp học
      if (!targetClass.studentIds.includes(studentIdToUse)) {
        updateClass(targetClass.id, {
          studentIds: [...targetClass.studentIds, studentIdToUse]
        });
      }

      await confirmSave(()=>setIsStudentModalOpen(false));
      showToast(
        `${previousClass ? "Đã chuyển" : "Đã ghép"} học sinh ${stdName.trim()} ${previousClass ? "từ lớp " + previousClass.code + " " : ""}vào lớp ${targetClass.name} (${targetClass.code})! Sĩ số: ${targetClass.studentIds.length + 1}/${targetClass.maxStudents} HS`,
        'success'
      );
    } finally { studentSavePending.current = false; }
  };

  // Lưu hồ sơ và mở ngay luồng Tạo lớp mới (1-1 hoặc 1-n khi chưa có lớp ghép)
  const handleSaveAndCreateClass = async () => {
    if (studentSavePending.current) return;
    studentSavePending.current = true;
    try {
      if(isSavingChanges)return;
      if (!requirePermission("Tạo, sửa, xóa lớp và cập nhật link phòng học")) return;
      if (!validateStudentForm()) return;
      if (!stdName.trim()) {
        showToast('Vui lòng nhập họ tên học sinh!', 'error');
        return;
      }
      if (!stdFatherPhone.trim() && !stdMotherPhone.trim()) {
        showToast('Vui lòng nhập số điện thoại của ít nhất Bố hoặc Mẹ để liên hệ!', 'error');
        return;
      }

      const fatherFormatted = stdFatherPhone.trim() ? (stdFatherName ? `${stdFatherName.trim()} (Bố)` : 'Bố') : '';
      const motherFormatted = stdMotherPhone.trim() ? (stdMotherName ? `${stdMotherName.trim()} (Mẹ)` : 'Mẹ') : '';

      let studentObj: StudentRecord;
      if (editingStudentId) {
        studentObj = {
          id: editingStudentId,
          name: stdName.trim(),
          grade: stdGrade,
          subject: stdSubject,
          model: stdModel,
          level: stdLevel,
          status: 'Chờ xếp lớp',
          fatherName: fatherFormatted,
          fatherPhone: stdFatherPhone.trim(),
          motherName: motherFormatted,
          motherPhone: stdMotherPhone.trim(),
          registrations: formRegistrations(),
          scheduleSlots: stdSlots,
          currentClassCode: undefined
        };
        if (!updateStudent(editingStudentId, studentObj)) return;
      } else {
        studentObj = {
          id: nextStudentId(),
          name: stdName.trim(),
          grade: stdGrade,
          subject: stdSubject,
          model: stdModel,
          level: stdLevel,
          fatherName: fatherFormatted,
          fatherPhone: stdFatherPhone.trim(),
          motherName: motherFormatted,
          motherPhone: stdMotherPhone.trim(),
          registrations: formRegistrations(),
          scheduleSlots: stdSlots,
          status: 'Chờ xếp lớp',
          currentClassCode: undefined
        };
        if (!addStudent(studentObj)) return;
        setEditingStudentId(studentObj.id);
      }

      await confirmSave(()=>{
      setIsStudentModalOpen(false);
      showToast(
        `Đã lưu hồ sơ học sinh ${stdName.trim()}. Đang mở form tạo lớp ${stdModel === '1-1' ? '1 Kèm 1' : stdModel} mới...`,
        'success'
      );

      setTimeout(() => {
        openCreateClass(studentObj);
      }, 150);
      });
    } finally { studentSavePending.current = false; }
  };

  // Class CRUD
  const openCreateClass = (preStudent?: StudentRecord) => {
    if (!requirePermission("Tạo, sửa, xóa lớp và cập nhật link phòng học")) return;
    setEditingClassId(null);
    const targetGrade = preStudent ? preStudent.grade : gradeOptions[0]?.id || '';
    const targetSub = preStudent ? preStudent.subject : activeSubjects[0]?.code || '';
    const targetLvl = preStudent ? preStudent.level : activeLevels[0]?.code || '';
    const targetMdl = preStudent ? preStudent.model : activeModels[0]?.code || '';

    setClsCategory(teachingCategories.find(item => item.options.some(option => option.id === targetGrade))?.id || '');
    setClsStatus('Chờ khai giảng');
    setClsGrade(targetGrade);
    setClsSubject(targetSub);
    setClsLevel(targetLvl);
    setClsModel(targetMdl);
    setClsName(`${subjectName(targetSub)} ${gradeName(targetGrade)} - ${levelName(targetLvl)} (${targetMdl})`);
    setClsCode(generateClassCode(targetSub, targetLvl));
    setClsRoomLink('');
    setClsSchedule(preStudent ? preStudent.scheduleSlots.join(', ') : '');
    setClsStartDate(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' }));setClsDurationId('');setClsCustomEndDate('');
    setClsSelectedStudentIds(preStudent ? [preStudent.id] : []);

    setClsTeacher('');

    setIsClassModalOpen(true);
  };

  const openEditClass = (c: ClassItem) => {
    setEditingClassId(c.id);
    setClsCode(c.code);
    setClsCategory(classCategoryId(c));
    setClsStatus(c.status || 'Đang học');
    setClsName(c.name);
    setClsGrade(c.grade);
    setClsSubject(c.subject);
    setClsLevel(c.level);
    setClsModel(c.model);
    setClsRoomLink(c.roomLink);
    setClsSchedule(c.schedule);
    setClsStartDate(c.startDate || '');setClsDurationId(c.durationCatalogId || (c.customEndDate?'CUSTOM':''));setClsCustomEndDate(c.customEndDate || '');
    setClsTeacher(c.teacherId || '');
    setClsSelectedStudentIds(c.studentIds);
    setIsClassModalOpen(true);
  };

  const handleSelectClassStudent = (student: StudentRecord, checked: boolean) => {
    if (!checked) { setClsSelectedStudentIds(prev => prev.filter(id => id !== student.id)); return; }
    if (clsSelectedStudentIds.includes(student.id)) return;
    const firstForNewClass = !editingClassId && clsSelectedStudentIds.length === 0;
    if (!firstForNewClass && (student.grade !== clsGrade || student.subject !== clsSubject || student.level !== clsLevel || student.model !== clsModel)) {
      showToast('Học sinh phải cùng môn, khối, trình độ và mô hình với lớp.', 'error'); return;
    }
    const max = models.find(item => item.code === (firstForNewClass ? student.model : clsModel))?.maxStudents;
    if (!max || clsSelectedStudentIds.length >= max) { showToast('Lớp đã đạt giới hạn sĩ số của mô hình.', 'error'); return; }
    if (firstForNewClass) {
      setClsCategory(teachingCategories.find(item => item.options.some(option => option.id === student.grade))?.id || '');
      setClsGrade(student.grade); setClsSubject(student.subject); setClsLevel(student.level); setClsModel(student.model);
      setClsName(subjectName(student.subject) + ' ' + gradeName(student.grade) + ' - ' + levelName(student.level) + ' (' + student.model + ')');
      setClsCode(generateClassCode(student.subject, student.level));
      setClsSchedule(student.scheduleSlots.join(', '));
    }
    setClsSelectedStudentIds(prev => [...prev, student.id]);
  };

  const handleSaveClassSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingClass) return;
    if (!requirePermission("Tạo, sửa, xóa lớp và cập nhật link phòng học")) return;
    if (!clsName.trim()) return;
    const existingClass=classes.find(item=>item.id===editingClassId);
    const customTerm=clsDurationId==='CUSTOM';
    const endDate=customTerm?clsCustomEndDate:classEndDate(clsStartDate,Number(selectedDuration?.code));
    if (customTerm ? (!clsStartDate || !endDate || endDate<clsStartDate) : ((!editingClassId || clsDurationId) && (!endDate || !selectedDuration || !(selectedDuration.status||existingClass?.durationCatalogId===selectedDuration.id)))) {showToast(customTerm?'Ngày kết thúc phải từ ngày bắt đầu lớp trở đi.':'Chọn ngày bắt đầu và thời hạn lớp hợp lệ từ danh mục.','error');return;}
    if(editingClassId && !existingClass){setClassSaveError('Lớp học không còn tồn tại. Hãy tải lại dữ liệu.');return;}
    const draft={subject:clsSubject,grade:clsGrade,model:clsModel,level:clsLevel,schedule:clsSchedule,studentIds:clsSelectedStudentIds};
    if (!editingClassId && !clsStartDate) { showToast('Chọn ngày bắt đầu lớp học.', 'error'); return; }
    const category = teachingCategories.find(item => item.id === clsCategory);
    if (!category || !category.options.some(option => option.id === clsGrade)) { showToast('Chọn loại lớp và khối con tương ứng từ danh mục.', 'error'); return; }
    if (!subjects.some(item => item.code === clsSubject) || !levels.some(item => item.code === clsLevel)) { showToast('Chọn môn học và trình độ từ danh mục.', 'error'); return; }
    const originalIds = existingClass?.studentIds || [];
    if (studentsNeedingClassValidation(existingClass,draft).some(id => {
      const profile=students.find(item=>item.id===id);
      const student = profile && studentForSubject(profile,clsSubject);
      return !student || student.grade !== clsGrade || student.subject !== clsSubject || student.level !== clsLevel || student.model !== clsModel || (!originalIds.includes(id) && (student.status !== 'Chờ xếp lớp' || Boolean(assignedClass(student))));
    })) { showToast('Danh sách đã chọn có học sinh không còn chờ lớp hoặc không khớp thông tin lớp. Vui lòng kiểm tra lại.', 'error'); return; }
    const targetSchedule = { id: editingClassId || '', subject: clsSubject, schedule: clsSchedule } as ClassItem;
    if (studentsNeedingScheduleValidation(existingClass,draft).some(id => studentScheduleConflict(id, targetSchedule, classes))) { showToast('Lịch lớp trùng với lớp môn khác của học sinh đã chọn.', 'error'); return; }
    const savedCode = editingClassId ? clsCode : generateClassCode(clsSubject, clsLevel);
    if (classes.some(item => item.id !== editingClassId && item.code === savedCode)) { showToast('Mã lớp bị trùng. Vui lòng kiểm tra lại.', 'error'); return; }

    // Bắt buộc phải có giáo viên HỢP LỆ
    if (!editingClassId && (!clsTeacher || !eligibleTeachersForClass.some(t => t.id === clsTeacher))) {
      showToast('Không thể lưu lớp học: Không tìm thấy giáo viên phù hợp hoặc chưa chọn giáo viên hợp lệ!', 'error');
      return;
    }

    const assignedTeacher = editingClassId ? teachers.find(t=>t.id===existingClass?.teacherId) : eligibleTeachersForClass.find(t => t.id === clsTeacher);

    const max = models.find(item => item.code === clsModel)?.maxStudents;
    if (!max) { showToast('Chọn mô hình lớp hợp lệ từ danh mục.', 'error'); return; }

    if (clsSelectedStudentIds.length > max) {
      showToast(`Vượt trần sĩ số: Mô hình ${clsModel} chỉ cho phép tối đa ${max} học sinh!`, 'error');
      return;
    }

    setSavingClass(true);
    setClassSaveError('');
    try {
      if (editingClassId) {
        const accepted = updateClass(editingClassId, classEditUpdates(existingClass!, {
          code: savedCode,
          categoryId: clsCategory,
          status: clsStatus,
          name: clsName.trim(),
          grade: clsGrade,
          subject: clsSubject,
          level: clsLevel,
          model: clsModel,
          maxStudents: max,
          roomLink: clsRoomLink.trim(),
          schedule: clsSchedule.trim(),
          startDate: clsStartDate || undefined,
          durationMonths: !customTerm&&selectedDuration?Number(selectedDuration.code):null,
          durationCatalogGroupId: !customTerm&&selectedDuration?durationCatalog!.id:null,
          durationCatalogId: !customTerm&&selectedDuration?selectedDuration.id:null,
          customEndDate: customTerm?endDate:null,
          endDate: endDate || null,
          studentIds: clsSelectedStudentIds
        }));
        if (!accepted) return;
      } else {
        const newClass: ClassItem = {
          id: 'CLS-' + crypto.randomUUID(),
          code: savedCode,
          categoryId: clsCategory,
          status: clsStatus,
          name: clsName.trim(),
          grade: clsGrade,
          subject: clsSubject,
          level: clsLevel,
          model: clsModel,
          maxStudents: max,
          studentIds: clsSelectedStudentIds,
          schedule: clsSchedule.trim(),
          startDate: clsStartDate,
          durationMonths: customTerm?null:Number(selectedDuration?.code),
          durationCatalogGroupId: !customTerm&&selectedDuration?durationCatalog!.id:null,
          durationCatalogId: !customTerm&&selectedDuration?selectedDuration.id:null,
          customEndDate: customTerm?endDate:null,
          endDate: endDate || null,
          roomLink: clsRoomLink.trim(),
          teacherName: assignedTeacher?.name || '',
          teacherId: assignedTeacher?.id,
          materials: []
        };
        if (!addClass(newClass)) return;
      }

      await waitForBusinessSave();
      setIsClassModalOpen(false);
    } catch (error) {
      setClassSaveError(error instanceof Error ? error.message : 'Chưa lưu được lớp học. Vui lòng thử lại.');
    } finally {
      setSavingClass(false);
    }
  };

  // Batch materials
  const openBatchMaterials = () => {
    if (!requirePermission("Thêm, sửa, xóa và nạp học liệu theo tuần")) return;
    setEditingMaterialClassId(null);
    const selectedWeek=teachingWeekForDate(new Date(`${materialRange.start || reportToday()}T12:00:00`));
    const week = selectedWeek.label;
    const month = selectedWeek.month;
    const categoryId = materialFilters.category?.[0] ||
      teachingCategories.find(category => category.options.some(option => option.id === materialFilters.grade?.[0]))?.id ||
      activeTeachingCategories[0]?.id || '';
    const categoryGrades = activeTeachingCategories.find(category => category.id === categoryId)?.options.map(option => option.id) || [];
    const selectedGrades = materialFilters.grade?.length
      ? materialFilters.grade.filter(grade => categoryGrades.includes(grade))
      : categoryGrades;
    const selectedLevels = materialFilters.level?.length ? materialFilters.level : activeLevels.map(level => level.code);
    const selectedSubject = materialFilters.subject?.[0] || activeSubjects[0]?.code || '';
    setBatchMonth(month);
    setBatchWeek(week);
    setBatchCategoryId(categoryId);
    setBatchGradeIds(selectedGrades);
    setBatchLevelIds(selectedLevels);
    setBatchSubject(selectedSubject);
    setBatchSelectedClassIds(classes.filter(item =>
      Boolean(categoryId) &&
      classCategoryId(item) === categoryId &&
      selectedGrades.includes(item.grade) &&
      selectedLevels.includes(item.level) &&
      item.subject === selectedSubject
    ).map(item => item.id));
    const existing = classes.find(item => item.id === classes.find(candidate =>
      candidate.subject === selectedSubject &&
      classCategoryId(candidate) === categoryId &&
      selectedGrades.includes(candidate.grade) &&
      selectedLevels.includes(candidate.level)
    )?.id)?.materials.filter(material => material.month === month && material.week === week) || [];
    const existingOne = existing.find(material => material.session === 1);
    const existingTwo = existing.find(material => material.session === 2);
    setBatchB1Title(existingOne?.title || '');
    setBatchB1Slide(existingOne?.slide || '');
    setBatchB1Lms(existingOne?.lms || '');
    setBatchB2Title(existingTwo?.title || '');
    setBatchB2Slide(existingTwo?.slide || '');
    setBatchB2Lms(existingTwo?.lms || '');
    setIsBatchGradeDropdownOpen(false);
    setIsBatchLevelDropdownOpen(false);
    setIsBatchClassDropdownOpen(false);
    setIsBatchMaterialModalOpen(true);
  };

  const openMaterialDetails = (item: ClassItem, month: string, week: string, materials: ClassItem['materials']) => {
    setMaterialDetails({ item, month, week, materials });
  };

  const openEditMaterials = (item: ClassItem, month: string, week: string, materials: ClassItem['materials']) => {
    if (!requirePermission("Thêm, sửa, xóa và nạp học liệu theo tuần")) return;
    if (!canAssignClassMaterials(item)) {showToast('Chỉ gắn học liệu cho lớp chờ khai giảng hoặc đang học, không tạm dừng và còn hạn.','warning');return;}
    const categoryId = classCategoryId(item);
    const sessionOne = materials.find(material => material.session === 1);
    const sessionTwo = materials.find(material => material.session === 2);
    setEditingMaterialClassId(item.id);
    setBatchMonth(month);
    setBatchWeek(week);
    setBatchCategoryId(categoryId);
    setBatchGradeIds([item.grade]);
    setBatchLevelIds([item.level]);
    setBatchSubject(item.subject);
    setBatchSelectedClassIds([item.id]);
    setBatchB1Title(sessionOne?.title || '');
    setBatchB1Slide(sessionOne?.slide || '');
    setBatchB1Lms(sessionOne?.lms || '');
    setBatchB2Title(sessionTwo?.title || '');
    setBatchB2Slide(sessionTwo?.slide || '');
    setBatchB2Lms(sessionTwo?.lms || '');
    setIsBatchMaterialModalOpen(true);
  };

  const handleDeleteMaterials = async () => {
    if (deletingMaterials || isSavingChanges) return;
    if (!requirePermission("Thêm, sửa, xóa và nạp học liệu theo tuần")) return;
    if (!pendingMaterialDelete) return;
    const { item, month, week } = pendingMaterialDelete;
    if (!classes.some(cls=>cls.id===item.id)) {showToast('Lớp học không còn tồn tại.','warning');setPendingMaterialDelete(null);return;}
    setDeletingMaterials(true);
    try {
      setClasses(previous=>previous.map(cls=>cls.id===item.id?{...cls,materials:(cls.materials || []).filter(material=>material.month!==month || material.week!==week)}:cls));
      await waitForBusinessSave();
      setPendingMaterialDelete(null);
      showToast('Đã xóa học liệu trong tuần đã chọn. Các buổi tương ứng không còn hiển thị trên lịch.','success');
    } catch(error) {showToast((error as Error).message || 'Không thể xóa học liệu. Vui lòng thử lại.','error');}
    finally {setDeletingMaterials(false);}
  };

  const applyBatchQuickWeek = (offset: number) => {
    const week = shiftTeachingWeek(offset);
    setBatchMonth(week.month);
    setBatchWeek(week.label);
    setIsBatchGradeDropdownOpen(false);
    setIsBatchLevelDropdownOpen(false);
    setIsBatchClassDropdownOpen(false);
  };

  const handleExecuteBatchMaterials = (e: React.FormEvent) => {
    if(isSavingChanges){e.preventDefault();return;}
    e.preventDefault();
    if (!requirePermission("Thêm, sửa, xóa và nạp học liệu theo tuần")) return;
    e.preventDefault();
    if (batchSelectedClassIds.length === 0) {
      showToast('Vui lòng chọn ít nhất 1 lớp học để phân phối học liệu!', 'error');
      return;
    }
    const selectedEligibleClassIds = batchSelectedClassIds.filter(id => batchEligibleClasses.some(item => item.id === id));
    if (!selectedEligibleClassIds.length) {
      showToast('Không có lớp nào phù hợp với loại lớp, môn học, khối và trình độ đã chọn.', 'error');
      return;
    }
    if (!batchWeek) {
      showToast('Vui lòng chọn tuần phân phối học liệu.', 'error');
      return;
    }

    const newMaterials: ClassItem['materials'] = [
      {
        month: batchMonth,
        week: batchWeek,
        session: 1,
        title: batchB1Title.trim(),
        slide: batchB1Slide.trim(),
        lms: batchB1Lms.trim()
      },
      {
        month: batchMonth,
        week: batchWeek,
        session: 2,
        title: batchB2Title.trim(),
        slide: batchB2Slide.trim(),
        lms: batchB2Lms.trim()
      }
    ];

    const changedMaterials = recentMaterialChanges(classes, selectedEligibleClassIds, newMaterials);
    const savedWeek = teachingWeeksForMonth(batchMonth).find(week => week.label === batchWeek);
    if (!batchAssignMaterials(selectedEligibleClassIds, newMaterials)) return;
    void confirmSave(() => {
      setIsBatchMaterialModalOpen(false);
      setEditingMaterialClassId(null);
      setRecentMaterials(changedMaterials);
      const updatedAt = Date.now();
      setMaterialUpdateTimes(previous => ({...previous, ...Object.fromEntries(changedMaterials.map(row => [`${row.classId}-${row.material.week}`, updatedAt]))}));
      setRecentMaterialWeek(batchWeek);
      setShowRecentMaterials(true);
      setDashboardFilter(null);
      setMaterialFilters({});
      if (savedWeek) {
        const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        setMaterialRange({start: iso(savedWeek.start), end: iso(savedWeek.end)});
      }
      showToast(`Đã lưu học liệu cho ${selectedEligibleClassIds.length} lớp học.`, 'success');
    });
  };

  // Download template for room links
  const downloadRoomLinkTemplate = () => {
    const missing = classes.filter(c => !c.roomLink || c.roomLink.trim() === '');
    if (missing.length === 0) {
      showToast('Tất cả các lớp hiện tại đều đã có link phòng học!', 'info');
      return;
    }

    let csv = '\uFEFF';
    csv += 'STT,Mã lớp,Tên lớp,Khối lớp,Môn học,Link Phòng Học (Điền link Zoom/ClassIn vào đây)\n';
    missing.forEach((c, idx) => {
      csv += [idx + 1,c.code,c.name,c.grade,subjectName(c.subject),''].map(value => '"' + String(value).replaceAll('"','""') + '"').join(',') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Mau_Nhap_Link_Phong_${missing.length}_Lop_Thieu.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(`Đã xuất file mẫu gồm ${missing.length} lớp chưa có link phòng!`, 'success');
  };

  const handleImportRoomFile = async () => {
    if (!requirePermission('Tạo, sửa, xóa lớp và cập nhật link phòng học') || roomImportBusy) return;
    if (!roomImportFile) { showToast('Vui lòng chọn file đã điền link phòng.', 'warning'); return; }
    setRoomImportBusy(true);
    try {
      const updates = await readRoomLinkFile(roomImportFile, classes);
      const result = batchImportRoomLinks(updates);
      await waitForBusinessSave();
      setIsImportRoomModalOpen(false); setRoomImportFile(null);
      showToast('Đã lưu link phòng cho ' + result.updated + ' lớp; bỏ qua ' + result.skipped + ' lớp đã có link.', 'success');
    } catch (error) { showToast((error as Error).message, 'error'); }
    finally { setRoomImportBusy(false); }
  };

  return (
    <div className="space-y-6">
      <DashboardFilterNotice selection={dashboardFilter} onClear={()=>setDashboardFilter(null)}/>
      {pauseClassIds.length > 0 && createPortal(<div className="workspace-ui fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 p-4 text-slate-800"><div role="dialog" aria-modal="true" aria-label="Tạm dừng lớp" aria-labelledby="class-pause-title" className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xl"><div className="border-b border-slate-100 px-5 py-4"><h2 id="class-pause-title" className="text-sm font-bold text-slate-800">Tạm dừng ({pauseClassIds.length} lớp)</h2></div><div className="space-y-4 px-5 py-4 text-xs"><p className="text-sm text-slate-600">Giữ nguyên giáo viên và học sinh. Lớp chỉ học lại khi bạn chọn Tiếp tục lớp. Bạn có thể sửa lý do khi lớp đang nghỉ.</p><label className="block text-sm">Loại sự cố / nghỉ học<ReportSelect value={pauseReason} onChange={event => setPauseReason(event.target.value)} className="mt-1 w-full rounded-lg border p-2"><option value="" disabled>Chọn từ danh mục sự cố</option>{pauseReasons.map(reason => <option key={reason.key} value={reason.key} disabled={!reason.isScheduledBreak && reason.creditCoeff===undefined}>{reason.group} · {reason.name}{!reason.isScheduledBreak && reason.creditCoeff===undefined ? ' (chưa có hệ số công)' : ''}</option>)}</ReportSelect></label>{!pauseReasons.length && <p className="text-sm text-amber-700">Chưa có lý do đang áp dụng. Vui lòng bật “Cho phép tạm dừng lớp” cho loại tương ứng trong Danh mục sự cố.</p>}<textarea aria-label="Chi tiết lý do khác" placeholder="Nhập lý do tạm dừng" value={pauseNote} onChange={event => setPauseNote(event.target.value)} className="w-full rounded-lg border p-2" /></div><div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3"><button type="button" disabled={isSavingChanges} onClick={() => setPauseClassIds([])} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40">Hủy</button><button type="button" disabled={!pauseReasons.some(entry => entry.key === pauseReason) || isSavingChanges} onClick={savePause} className="rounded-lg bg-[#FF5C00] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#E05200] disabled:opacity-40">Lưu lý do</button></div></div></div>, document.body)}
      {/* Header Banner Phân hệ 4 Quản trị chuẩn Figma */}
      {activeTab !== 'materials' && <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold text-slate-800">{activeTab === 'classes' ? 'Quản lý Lớp học' : 'Hồ sơ Học sinh'}</h1>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Tiếp nhận hồ sơ, khởi tạo lớp gán link phòng Zoom/ClassIn, ghép lớp chặn trần sĩ số và phân phối học liệu động theo tuần.
          </p>
        </div>

      </div>}

      {/* ================= TAB 1: HỒ SƠ HỌC SINH ================= */}
      {activeTab === 'students' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setIsStudentFilterOpen(true)}
                className="px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                title="Mở bộ lọc học sinh từ cột bên phải"
              >
                <Filter className="w-3.5 h-3.5 text-emerald-600" />
                <span>Bộ lọc Học sinh</span>
                <span className="px-1.5 py-0.2 rounded-md bg-white text-emerald-700 text-[10px] font-bold border border-emerald-200">
                  {filteredStudents.length} HS
                </span>
              </button>

              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  value={stdSearch}
                  onChange={e => setStdSearch(e.target.value)}
                  placeholder="Tìm nhanh tên bé, SĐT, mã HS..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-medium text-slate-800 focus:bg-white focus:outline-none focus:border-[#FF5C00]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
            <ProfileExcelImport kind="students" disabled={!can("Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy")} />
            <button
              disabled={!can("Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy")} onClick={openCreateStudent}
              className="w-full sm:w-auto px-4 py-2 bg-[#FF5C00] hover:bg-[#E05200] text-white text-xs font-semibold rounded-xl shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Tiếp Nhận Học Sinh Mới</span>
            </button>
            </div>
          </div>

          {/* Bảng danh sách học sinh */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
            <div className="workspace-table-scroll overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                  <tr>
                    {studentColumns.map(column=><th key={column.label} className="py-3 px-3 text-left whitespace-nowrap"><MultiSelectColumnFilter {...column}/></th>)}
                    <th className="py-3 px-3 text-center table-sticky-action-th">Thao tác</th>
                  </tr>
                </thead>
                <PaginatedTableBody className="divide-y divide-slate-100 text-xs">
                  {filteredStudents.length === 0 && <tr><td colSpan={11} className="px-4 py-2 text-center"><EmptyState title="Không có học sinh phù hợp với bộ lọc." onReset={resetStudentFilters} /></td></tr>}
                  {filteredStudents.map(student => <tr key={student.id + student.subject} className="hover:bg-slate-50" data-sort-time={recordSortTime(student)}>
                    <td className="px-3 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">{student.id}</td>
                    <td className="px-3 py-3 font-semibold text-[#FF5C00] min-w-36">{student.name}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{teachingCategories.find(category=>category.options.some(option=>option.id===student.grade))?.name || '?'}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{gradeName(student.grade)}</td>
                    <td className="px-3 py-3 min-w-36">{studentClassInfo(student, true)}</td>
                    <td className="px-3 py-3">{student.subject ? subjectName(student.subject) : 'Chưa đăng ký môn'}</td>
                    <td className="px-3 py-3 whitespace-nowrap"><span className="rounded bg-indigo-50 px-2 py-1 text-indigo-700">{levelName(student.level)}</span></td>
                    <td className="px-3 py-3 whitespace-nowrap"><span className="rounded bg-orange-50 px-2 py-1 font-semibold text-[#FF5C00]">{student.model}</span></td>
                    <td className="px-3 py-3 min-w-44 text-[11px] text-slate-600">{student.scheduleSlots.length ? student.scheduleSlots.map(slot => <div key={slot}>{slot}</div>) : 'Chưa đăng ký'}</td>
                    <td className="px-3 py-3 whitespace-nowrap"><span className={`px-2 py-1 rounded-full border text-[10px] font-semibold ${statusColor(student.status)}`}>{student.subject?student.status:'Chưa đăng ký học'}</span></td>
                    <td className="px-3 py-3 table-sticky-action-td"><div className="flex items-center justify-center gap-1">
                      <button type="button" onClick={() => setViewingDetailStudent(student)} title="Chi tiết học sinh và phụ huynh" className="p-1.5 rounded hover:bg-blue-50 text-blue-600"><Eye className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => openEditStudent(student)} title="Sửa thông tin và ghép lớp" className="p-1.5 rounded hover:bg-orange-50 text-[#FF5C00]"><Pencil className="w-3.5 h-3.5" /></button>
                      <RowActionMenu label={'Thao tác khác của '+student.name+' · '+student.id} actions={[
                        ...(student.status==='Đã thôi học'?[{label:'Đăng ký học lại',onSelect:()=>openReenrollment(student),disabled:!can('Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy')}]:[]),
                        {label:student.subject?'Học thêm môn':'Đăng ký học',onSelect:()=>openAddSubject(student),disabled:!can('Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy')||!availableAdditionalSubjects(student).length}
                      ]}/>
                      <button type="button" disabled={isSavingChanges || !can('Tiếp nhận học sinh, nhu cầu môn & bảo lưu/hủy')} onClick={() => setPendingDelete(student.subject ? {type:'registration',id:student.id,name:student.name,subject:student.subject} : {type:'student',id:student.id,name:student.name})} title={student.subject ? 'Xóa đăng ký môn '+subjectName(student.subject) : 'Xóa hồ sơ học sinh'} aria-label={student.subject ? 'Xóa đăng ký môn '+subjectName(student.subject)+' của '+student.name : 'Xóa hồ sơ '+student.name} className="p-1.5 rounded text-slate-400 hover:text-red-600 disabled:opacity-40"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div></td>
                  </tr>)}
                </PaginatedTableBody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: QUẢN LÝ LỚP HỌC ================= */}
      {activeTab === 'classes' && (
        <div className="space-y-4">
          {can('Tạo, sửa, xóa lớp và cập nhật link phòng học') && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
            <span className="mr-auto text-slate-600">Đã chọn {selectedClasses.length} lớp trong bộ lọc</span>
            <button type="button" disabled={!selectedClasses.some(item => !item.paused) || isSavingChanges} onClick={() => bulkPauseClasses(true)} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-800 disabled:opacity-40">Tạm dừng lớp đã chọn</button>
            <button type="button" disabled={!selectedClasses.some(item => item.paused) || isSavingChanges} onClick={() => bulkPauseClasses(false)} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-800 disabled:opacity-40">Tiếp tục lớp đã chọn</button>
            {selectedClassIds.length > 0 && <button type="button" onClick={() => setSelectedClassIds([])} className="px-2 py-1.5 text-slate-500">Bỏ chọn</button>}
          </div>}
          <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setIsClassFilterOpen(true)}
                className="px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                title="Mở bộ lọc lớp học từ cột bên phải"
              >
                <Filter className="w-3.5 h-3.5 text-indigo-600" />
                <span>Bộ lọc Lớp học</span>
                <span className="px-1.5 py-0.2 rounded-md bg-white text-indigo-700 text-[10px] font-bold border border-indigo-200">
                  {filteredClasses.length} lớp
                </span>
              </button>

              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  value={clsSearch}
                  onChange={e => setClsSearch(e.target.value)}
                  placeholder="Tìm nhanh mã lớp, tên lớp, giáo viên..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 font-medium text-slate-800 focus:bg-white focus:outline-none focus:border-[#FF5C00]"
                />
              </div>
            </div>

            <button
              onClick={() => openCreateClass()}
              className="w-full sm:w-auto px-4 py-2 bg-[#FF5C00] hover:bg-[#E05200] text-white text-xs font-semibold rounded-xl shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Khởi Tạo Lớp Học Mới</span>
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden"><div className="workspace-table-scroll overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn"><table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px]"><tr>
              <th className="px-3 py-3"><input type="checkbox" aria-label="Chọn tất cả lớp có thể tạm dừng trong bộ lọc, gồm mọi trang" title="Chọn tất cả lớp trong bộ lọc (mọi trang)" checked={allClassesSelected} disabled={!selectableClasses.length || !can('Tạo, sửa, xóa lớp và cập nhật link phòng học')} onChange={event => setSelectedClassIds(event.target.checked ? selectableClasses.map(item => item.id) : [])} className="accent-orange-500" /></th>
              {([['Mã lớp','code'],['Tên lớp','name'],['Cấp học / lớp dạy','category'],['Khối lớp','grade'],['Môn học','subject'],['Mô hình','model'],['Trình độ','level'],['Lịch học','schedule'],['Sĩ số','occupancy'],['Trạng thái','status'],['Giáo viên','teacher']] as [string, ClassFilterKey][]).map(([label,key]) => <th key={key} className="py-3 px-3 whitespace-nowrap">{classColumn(label,key)}</th>)}
              <th className="py-3 px-3 text-center table-sticky-action-th">Thao tác</th>
            </tr></thead><PaginatedTableBody className="divide-y divide-slate-100">
              {!filteredClasses.length && <tr><td colSpan={13} className="px-4 py-2 text-center"><EmptyState title="Không có lớp học phù hợp với bộ lọc." onReset={() => { setClsFilters({}); setClsSearch(''); }} /></td></tr>}
              {filteredClasses.map(item => <tr key={item.id} className="hover:bg-slate-50" data-sort-time={recordSortTime(item)}>
                <td className="px-3 py-3"><input type="checkbox" aria-label={'Chọn lớp ' + item.code} checked={selectedClasses.some(selected => selected.id === item.id)} disabled={['Dừng lớp', 'Đã kết thúc'].includes(item.status || '') || !can('Tạo, sửa, xóa lớp và cập nhật link phòng học')} onChange={event => setSelectedClassIds(previous => event.target.checked ? [...previous.filter(id => id !== item.id), item.id] : previous.filter(id => id !== item.id))} className="accent-orange-500" /></td>
                <td className="px-3 py-3 font-mono font-semibold text-[#FF5C00] whitespace-nowrap">{item.code}</td><td className="px-3 py-3 font-semibold min-w-40">{item.name}</td>
                <td className="px-3 py-3 whitespace-nowrap">{classCategoryName(item)}</td><td className="px-3 py-3 whitespace-nowrap">{gradeName(item.grade)}</td><td className="px-3 py-3 whitespace-nowrap text-[#FF5C00]">{subjectName(item.subject)}</td>
                <td className="px-3 py-3"><span className="rounded bg-orange-50 text-[#FF5C00] px-2 py-1 font-semibold">{item.model}</span></td><td className="px-3 py-3 whitespace-nowrap"><span className="rounded bg-blue-50 text-blue-700 px-2 py-1">{levelName(item.level)}</span></td>
                <td className="px-3 py-3 min-w-44 text-[11px]">{item.schedule || 'Chưa có lịch'}{item.startDate && <div className="mt-1 text-slate-500">Bắt đầu: {new Date(`${item.startDate}T00:00:00`).toLocaleDateString('vi-VN')}</div>}</td><td className="px-3 py-3 whitespace-nowrap"><span className={item.studentIds.length >= item.maxStudents ? 'font-semibold text-amber-600' : 'font-semibold text-emerald-700'}>{item.studentIds.length}/{item.maxStudents}</span></td>
                <td className="px-3 py-3 whitespace-nowrap"><span className={'px-2 py-1 rounded text-[10px] font-semibold ' + (item.status === 'Dừng lớp' ? 'bg-red-50 text-red-700' : item.status === 'Đã kết thúc' ? 'bg-slate-100 text-slate-500' : item.paused ? 'bg-amber-50 text-amber-700' : (item.status || 'Đang học') === 'Đang học' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700')}>{classStatusLabel(item)}</span></td>
                <td className="px-3 py-3 min-w-32">{item.teacherName || 'Chưa phân công'}</td>
                <td className="px-3 py-3 table-sticky-action-td"><div className="flex items-center justify-center gap-1"><button type="button" title="Xem chi tiết lớp" aria-label={'Xem chi tiết lớp ' + item.name} onClick={() => setViewingClassId(item.id)} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded"><Eye className="w-3.5 h-3.5" /></button><button type="button" title="Sửa lớp" onClick={() => openEditClass(item)} className="p-1.5 text-[#FF5C00] hover:bg-orange-50 rounded"><Pencil className="w-3.5 h-3.5" /></button><RowActionMenu label={'Thao tác khác của lớp '+item.code} actions={[
                  ...(!['Dừng lớp', 'Đã kết thúc'].includes(item.status || '') ? [
                    {label:item.paused ? 'Tiếp tục lớp' : 'Tạm dừng tạm thời',disabled:!can('Tạo, sửa, xóa lớp và cập nhật link phòng học'),onSelect:()=>item.paused ? updateClass(item.id, {paused:false}) : openPause([item])},
                    ...(item.paused ? [{label:'Sửa lý do tạm dừng',disabled:!can('Tạo, sửa, xóa lớp và cập nhật link phòng học'),onSelect:()=>openPause([item])}] : []),
                    {label:'Dừng hẳn',disabled:!can('Tạo, sửa, xóa lớp và cập nhật link phòng học'),onSelect:async()=>{
                      if(await confirmAction('Dừng hẳn lớp? Học sinh sẽ về Chờ xếp lớp. Học liệu tương lai chưa sử dụng sẽ được xóa và các ca tương lai được ẩn khỏi lịch giáo viên. Lịch sử buổi đã học và công được giữ nguyên.'))
                        updateClass(item.id, {status:'Dừng lớp',paused:false}, 'Đã dừng hẳn lớp và giải phóng ca. Học sinh về Chờ xếp lớp của môn này.');
                    }}
                  ] : []),
                  {label:'Xóa lớp vĩnh viễn',disabled:!can('Tạo, sửa, xóa lớp và cập nhật link phòng học'),onSelect:()=>setPendingDelete({type:'class',id:item.id,name:item.name})}
                ]}/></div></td>
              </tr>)}
            </PaginatedTableBody></table></div></div>
        </div>
      )}

      {/* ================= TAB 3: PHÂN PHỐI HỌC LIỆU ================= */}
      {activeTab === 'materials' && (
        <div className="space-y-4">
          <header className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs xl:flex-row xl:items-center xl:justify-between">
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-slate-800">Phân phối học liệu</h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Phân phối và tra cứu học liệu của các lớp theo tuần.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5" role="group" aria-label="Thao tác phân phối học liệu">
              <button
                type="button"
                disabled={!can("Thêm, sửa, xóa và nạp học liệu theo tuần")} onClick={openBatchMaterials}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#FF5C00] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#E05200] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FolderKanban className="h-4 w-4" />
                <span>Phân phối học liệu</span>
              </button>
              <button
                type="button"
                onClick={() => setIsImportRoomModalOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                <span>Nhập link phòng</span>
              </button>
              <button
                type="button"
                onClick={downloadRoomLinkTemplate}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200"
              >
                <Download className="h-4 w-4" />
                <span>Tải mẫu Excel</span>
              </button>
            </div>
          </header>

          <PeriodToolbar label="Thời gian học liệu" range={materialRange} onChange={range=>{setDashboardFilter(null);setMaterialRange(range);setShowRecentMaterials(false);}} initialPeriod="week"/>

          {recentMaterialWeek && <section aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div>
              <h3 className="text-sm font-bold text-emerald-900">Lần phân phối vừa lưu · {recentMaterials.length} buổi / {new Set(recentMaterials.map(row => row.classId)).size} lớp</h3>
              <p className="mt-1 text-xs text-emerald-800">{recentMaterialWeek}</p>
              <p className="mt-1 text-[11px] text-emerald-700">{showRecentMaterials ? 'Chỉ hiển thị học liệu có thay đổi trong lần lưu thành công gần nhất.' : 'Bạn đang xem danh sách tra cứu học liệu.'}</p>
            </div>
            <div className="flex gap-2">
              <button type="button" aria-pressed={showRecentMaterials} onClick={() => setShowRecentMaterials(true)} className={`rounded-lg border px-3 py-2 text-xs font-semibold ${showRecentMaterials ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-emerald-200 bg-white text-emerald-800'}`}>Vừa cập nhật ({recentMaterials.length})</button>
              <button type="button" aria-pressed={!showRecentMaterials} onClick={() => setShowRecentMaterials(false)} className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800">Xem tất cả</button>
            </div>
          </section>}

          {showRecentMaterials ? <RecentMaterialResults rows={recentMaterials} classStatusLabels={Object.fromEntries(classes.map(item => [item.id, materialClassStatusLabel(item)]))} /> : <>
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Tra cứu học liệu đã phân phối</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">Chọn thời gian ở trên; lọc theo cột hoặc mở bộ lọc nâng cao để tìm lớp, khối và trạng thái.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
              <ReportSelect aria-label="Sắp xếp theo thời gian cập nhật học liệu" value={materialSort} onChange={event => setMaterialSort(event.target.value as 'newest' | 'oldest')} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                <option value="newest">Cập nhật mới nhất</option>
                <option value="oldest">Cập nhật cũ nhất</option>
              </ReportSelect>
              <button type="button" onClick={() => setIsMaterialFilterOpen(true)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <Filter className="h-4 w-4 text-[#FF5C00]" /> Bộ lọc nâng cao
                {activeMaterialFilterCount > 0 && <span className="rounded-full bg-[#FF5C00] px-1.5 py-0.5 text-[10px] text-white">{activeMaterialFilterCount}</span>}
              </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
              <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-600">Số lớp: <strong className="text-slate-800">{new Set(materialRowsForView.map(row=>row.item.id)).size}</strong></span>
              <span className="rounded-lg bg-blue-50 px-2.5 py-1.5 text-blue-700">Lớp có học liệu: <strong>{new Set(materialRowsForView.filter(({ materials }) => materials.length > 0).map(row=>row.item.id)).size}</strong></span>
              <span className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-emerald-700">Số buổi đã gắn: <strong>{materialRowsForView.reduce((total, { materials }) => total + materials.length, 0)}</strong></span>
            </div>
          </section>

          {/* Bảng lịch sử học liệu theo lớp */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
            <div className="workspace-table-scroll overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
              <table className="w-full min-w-[1200px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3.5 px-4 font-mono">{materialColumnFilter('Mã lớp', 'code')}</th>
                    <th className="py-3.5 px-4">{materialColumnFilter('Tên lớp', 'name')}</th>
                    <th className="py-3.5 px-4">{materialColumnFilter('Khối / Môn', 'gradeSubject')}</th>
                    <th className="py-3.5 px-4">{materialColumnFilter('Mô hình', 'model')}</th>
                    <th className="py-3.5 px-4">{materialColumnFilter('Trình độ', 'level')}</th>
                    <th className="py-3.5 px-4">Tuần học liệu</th>
                    <th className="py-3.5 px-4">{materialColumnFilter('Trạng thái lớp', 'status')}</th>
                    <th className="py-3.5 px-4">{materialColumnFilter('Học liệu Buổi 1', 'lessonOne')}</th>
                    <th className="py-3.5 px-4">{materialColumnFilter('Học liệu Buổi 2', 'lessonTwo')}</th>
                    <th className="py-3.5 px-4">{materialColumnFilter('Trạng thái học liệu', 'materialStatus')}</th>
                    <th className="py-3.5 px-4 text-center table-sticky-action-th">Hành động</th>
                  </tr>
                </thead>
                <PaginatedTableBody sortOrder={materialSort} onSortOrderChange={order => setMaterialSort(order === 'oldest' ? 'oldest' : 'newest')} className="divide-y divide-slate-100 font-normal">
                  {materialRowsForView.map(({ item: c, month, week, materials }) => {
                    const hasMat = materials.length > 0;
                    const sessionOne = materials.find(material => material.session === 1);
                    const sessionTwo = materials.find(material => material.session === 2);
                    return (
                      <tr key={`${c.id}-${month}-${week}`} data-sort-time={materialRowUpdateTime({item:c, week, materials}, materialUpdateTimes)} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono font-bold text-[#FF5C00]">{c.code}</td>
                        <td className="py-3 px-4 font-bold text-slate-800">{c.name}</td>
                        <td className="py-3 px-4 font-medium text-slate-700">
                          <span className="block">{gradeName(c.grade)}</span>
                          <span className="mt-0.5 block text-[10px] text-slate-500">{subjectName(c.subject)}</span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-slate-700">{models.find(model => model.code === c.model)?.name || c.model}</td>
                        <td className="py-3 px-4 whitespace-nowrap"><span className="rounded bg-blue-50 px-2 py-1 text-blue-700">{levelName(c.level)}</span></td>
                        <td className="py-3 px-4 min-w-52 text-[11px] text-slate-600">{week || 'Chưa có học liệu trong khoảng đã chọn'}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={`rounded border px-2 py-1 text-[10px] font-semibold ${['Dừng lớp', 'Đã kết thúc'].includes(effectiveClassStatus(c)) ? 'border-red-200 bg-red-50 text-red-700' : c.paused ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{materialClassStatusLabel(c)}</span>
                          {c.endDate && <div className="mt-1 text-[10px] text-slate-500">Hạn cuối: {c.endDate.split('-').reverse().join('/')}</div>}
                        </td>
                        <td className="py-3 px-4 min-w-44 text-slate-700">{sessionOne?.title || <span className="text-slate-400">Chưa gắn</span>}</td>
                        <td className="py-3 px-4 min-w-44 text-slate-700">{sessionTwo?.title || <span className="text-slate-400">Chưa gắn</span>}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {hasMat ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px]">
                              <CheckCircle className="w-3.5 h-3.5" /> Đã gắn {materials.length} buổi
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-medium text-[10px] border border-amber-200">
                              Chưa có trong kỳ này
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center table-sticky-action-td">
                          <div className="flex justify-center gap-2">
                            <button type="button" title="Chi tiết học liệu" aria-label={`Chi tiết học liệu lớp ${c.name}`} onClick={() => openMaterialDetails(c, month, week, materials)} className="rounded p-1.5 text-blue-600 hover:bg-blue-50"><Eye className="h-3.5 w-3.5" /></button>
                            <button type="button" title="Cập nhật học liệu trong tuần đã chọn" aria-label={`Cập nhật học liệu lớp ${c.name}`} disabled={!hasMat || !canAssignClassMaterials(c)} onClick={() => openEditMaterials(c, month, week, materials)} className="inline-flex items-center gap-1 rounded px-2 py-1.5 text-[#FF5C00] hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-40"><Pencil className="h-3.5 w-3.5" /><span className="text-[11px] font-semibold">Cập nhật</span></button>
                            <button type="button" title="Xóa học liệu trong tuần đang chọn" aria-label={`Xóa học liệu lớp ${c.name}`} disabled={!hasMat || deletingMaterials || isSavingChanges || !can('Thêm, sửa, xóa và nạp học liệu theo tuần')} onClick={() => setPendingMaterialDelete({ item: c, month, week })} className="inline-flex items-center gap-1 rounded px-2 py-1.5 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /><span className="whitespace-nowrap text-[11px] font-semibold">Xóa học liệu</span></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!materialRowsForView.length && <tr><td colSpan={11} className="px-4 py-2 text-center"><EmptyState title="Không có lớp nào khớp với bộ lọc hiện tại." /></td></tr>}
                </PaginatedTableBody>
              </table>
            </div>
          </div>
          </>}
        </div>
      )}

      {pendingDelete && <div className="workspace-ui fixed inset-0 z-[100] bg-slate-900/40 flex items-center justify-center p-4 text-slate-800" onClick={() => setPendingDelete(null)} onKeyDown={event => { if (event.key === 'Escape') setPendingDelete(null); }}>
        <div role="alertdialog" aria-modal="true" aria-labelledby="delete-confirm-title" aria-describedby="delete-confirm-description" className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xl" onClick={event => event.stopPropagation()}>
          <div className="border-b border-slate-100 px-5 py-4"><h3 id="delete-confirm-title" className="text-sm font-bold text-slate-800">Xác nhận xóa {pendingDelete.type === 'registration' ? 'đăng ký môn' : pendingDelete.type === 'student' ? 'học sinh' : 'lớp học'}</h3></div><div className="px-5 py-4">
          <p id="delete-confirm-description" className="text-xs leading-relaxed text-slate-600">{pendingDelete.type === 'registration' ? <>Xóa đăng ký môn <strong>{subjectName(pendingDelete.subject)}</strong> của học sinh <strong>{pendingDelete.name}</strong>?</> : <>Bạn có muốn xóa {pendingDelete.type === 'student' ? 'học sinh' : 'lớp học'} <strong>{pendingDelete.name}</strong> không?</>}</p>
          <p className="mt-2 text-xs text-slate-500">{pendingDelete.type === 'registration' ? 'Chỉ xóa đăng ký môn này khi chưa có lớp. Hồ sơ học sinh, các môn khác và lớp của các môn khác được giữ nguyên.' : pendingDelete.type === 'student' ? 'Chỉ xóa hồ sơ khi học sinh không còn lớp đang hoạt động.' : 'Chỉ xóa khi chưa có bất kỳ buổi học nào, kể cả buổi chưa diễn ra. Xóa vĩnh viễn lớp, lịch và học liệu của lớp cùng lịch sử xếp/gỡ học sinh riêng của lớp; không thể hoàn tác. Hồ sơ học sinh được giữ và về Chờ xếp lớp. Lớp có lịch sử chuyển sang/từ lớp khác sẽ được giữ lại.'}</p>
          </div><div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
            <button type="button" autoFocus onClick={() => setPendingDelete(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">Hủy</button>
            <button type="button" disabled={isSavingChanges} onClick={() => void handleConfirmDelete()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40">{isSavingChanges ? 'Đang xử lý…' : 'Xóa'}</button>
          </div>
        </div>
      </div>}
      {pendingMaterialDelete && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setPendingMaterialDelete(null)} onKeyDown={event => { if (event.key === 'Escape') setPendingMaterialDelete(null); }}>
        <div role="alertdialog" aria-modal="true" aria-labelledby="material-delete-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl" onClick={event => event.stopPropagation()}>
          <h3 id="material-delete-title" className="text-base font-bold text-slate-800">Xác nhận xóa học liệu</h3>
          <p className="mt-3 text-sm text-slate-600">Xóa toàn bộ học liệu của lớp <strong>{pendingMaterialDelete.item.name}</strong> trong tuần <strong>{pendingMaterialDelete.week}</strong>?</p>
          <p className="mt-2 text-xs text-slate-500">Các buổi của tuần này sẽ không còn hiển thị trên lịch giáo viên và danh sách buổi học. Dữ liệu buổi học, nhận xét và công đã lưu vẫn được giữ.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setPendingMaterialDelete(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">Hủy</button>
            <button type="button" disabled={deletingMaterials || isSavingChanges || !can("Thêm, sửa, xóa và nạp học liệu theo tuần")} onClick={()=>void handleDeleteMaterials()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40">{deletingMaterials?'Đang xóa…':'Xóa học liệu'}</button>
          </div>
        </div>
      </div>}
      {materialDetails && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/55 p-4" onClick={() => setMaterialDetails(null)} onKeyDown={event => { if (event.key === 'Escape') setMaterialDetails(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="material-details-title" className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6" onClick={event => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 id="material-details-title" className="text-base font-bold text-slate-800">Chi tiết học liệu</h2>
                <p className="mt-1 font-mono text-xs font-semibold text-[#FF5C00]">{materialDetails.item.code} · {materialDetails.item.name}</p>
              </div>
              <button type="button" aria-label="Đóng chi tiết học liệu" onClick={() => setMaterialDetails(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
            </div>
            <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
              {[
                ['Loại lớp', classCategoryName(materialDetails.item)],
                ['Khối / Môn', `${gradeName(materialDetails.item.grade)} / ${subjectName(materialDetails.item.subject)}`],
                ['Trình độ', levelName(materialDetails.item.level)],
                ['Mô hình lớp', models.find(model => model.code === materialDetails.item.model)?.name || materialDetails.item.model],
                ['Giáo viên', materialDetails.item.teacherName || 'Chưa phân công'],
                ['Thời gian', materialDetails.week ? `${materialDetails.month} · ${materialDetails.week}` : 'Chưa có học liệu trong tuần này']
              ].map(([label, value]) => <div key={label}><dt className="text-slate-500">{label}</dt><dd className="mt-1 font-semibold text-slate-800">{value}</dd></div>)}
              <div className="sm:col-span-2"><dt className="text-slate-500">Phòng Zoom/ClassIn</dt><dd className="mt-1">{materialDetails.item.roomLink ? <a href={materialDetails.item.roomLink} target="_blank" rel="noreferrer" className="break-all font-medium text-indigo-600 hover:underline">{materialDetails.item.roomLink}</a> : <span className="text-slate-400">Chưa có link phòng</span>}</dd></div>
            </dl>
            <div className="mt-5 space-y-3">
              {[1, 2].map(sessionNumber => {
                const material = materialDetails.materials.find(item => item.session === sessionNumber);
                return <section key={sessionNumber} className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-sm font-bold text-slate-800">Buổi {sessionNumber}</h3>
                  {material ? <>
                    <p className="mt-2 text-sm font-semibold text-slate-700">{material.title || 'Chưa có tên bài học'}</p>
                    <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                      <div><span className="block text-slate-500">Slide</span>{material.slide ? <a href={material.slide} target="_blank" rel="noreferrer" className="mt-1 block break-all font-medium text-indigo-600 hover:underline">Mở slide ↗<span className="sr-only"> {material.slide}</span></a> : <span className="mt-1 block text-slate-400">Chưa có link</span>}</div>
                      <div><span className="block text-slate-500">Bài tập LMS</span>{material.lms ? <a href={material.lms} target="_blank" rel="noreferrer" className="mt-1 block break-all font-medium text-indigo-600 hover:underline">Mở bài tập ↗<span className="sr-only"> {material.lms}</span></a> : <span className="mt-1 block text-slate-400">Chưa có link</span>}</div>
                    </div>
                  </> : <p className="mt-2 text-xs text-slate-400">Chưa gắn học liệu cho buổi này trong tuần được chọn.</p>}
                </section>;
              })}
            </div>
            <div className="mt-5 flex justify-end border-t border-slate-100 pt-4"><button type="button" onClick={() => setMaterialDetails(null)} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700">Đóng</button></div>
          </div>
        </div>, document.body
      )}
      {/* ================= MODAL: TIẾP NHẬN HỌC SINH MỚI ================= */}
      {isStudentModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-base text-slate-800">
                {isReenrolling ? `Đăng ký học lại · ${stdName}` : isAddingSubject ? `Học thêm môn · ${stdName}` : editingStudentId ? 'Chỉnh Sửa Hồ Sơ Học Sinh' : 'Tiếp Nhận Hồ Sơ Học Sinh Mới'}
              </h3>
              <button onClick={() => setIsStudentModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudentSubmit} className="mt-4 space-y-4 text-xs">
              <fieldset className="space-y-3"><legend className="font-semibold text-[#FF5C00] mb-2">Thông tin học tập</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-slate-600">Họ và tên học sinh <span className="text-red-600" aria-hidden="true">*</span><input type="text" required value={stdName} onChange={e => setStdName(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg" /></label>
                  <label className="block text-slate-600">Cấp học<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required disabled={studentGradeLocked} value={stdCategory} onChange={e => { setStdCategory(e.target.value); setStdGrade(''); }} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg bg-white"><option value="">Chọn cấp học</option>{studentFormCategories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</ReportSelect></label>
                  <label className="block text-slate-600">Khối lớp<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required disabled={studentGradeLocked || !stdCategory} value={stdGrade} onChange={e => setStdGrade(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg bg-white"><option value="">{!stdCategory ? 'Chọn cấp học trước' : studentFormGrades.length ? 'Chọn khối lớp' : 'Cấp học chưa có khối lớp'}</option>{studentFormGrades.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}{stdGrade && !studentFormGrades.some(item => item.id === stdGrade) && <option value={stdGrade}>{gradeName(stdGrade)} (đã lưu)</option>}</ReportSelect></label>
                  <label className="block text-slate-600">Môn học<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required disabled={isReenrolling} value={stdSubject} onChange={e => selectStudentSubject(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg bg-white"><option value="">Chọn môn học</option>{formSubjectOptions.map(item => ({value:item.code,label:item.name})).map(item => <option key={item.value} value={item.value}>{item.label}</option>)}{stdSubject && !activeSubjects.map(item => ({value:item.code,label:item.name})).some(item => item.value === stdSubject) && <option value={stdSubject}>{stdSubject} (đã lưu)</option>}</ReportSelect></label>
                  <label className="block text-slate-600">Trình độ<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required disabled={studentStudyFieldsLocked} value={stdLevel} onChange={e => setStdLevel(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg bg-white"><option value="">Chọn trình độ</option>{activeLevels.map(item => ({value:item.code,label:item.name})).map(item => <option key={item.value} value={item.value}>{item.label}</option>)}{stdLevel && !activeLevels.map(item => ({value:item.code,label:item.name})).some(item => item.value === stdLevel) && <option value={stdLevel}>{stdLevel} (đã lưu)</option>}</ReportSelect></label>
                  <label className="block text-slate-600">Mô hình lớp<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required disabled={studentStudyFieldsLocked} value={stdModel} onChange={e => setStdModel(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg bg-white"><option value="">Chọn mô hình lớp</option>{activeModels.map(item => ({value:item.code,label:item.name})).map(item => <option key={item.value} value={item.value}>{item.label}</option>)}{stdModel && !activeModels.map(item => ({value:item.code,label:item.name})).some(item => item.value === stdModel) && <option value={stdModel}>{stdModel} (đã lưu)</option>}</ReportSelect></label>
                  <label className="block text-slate-600">Trạng thái<ReportSelect disabled={Boolean(assignedClass(editingSubjectProfile))} value={stdStatus} onChange={e => setStdStatus(e.target.value as StudentRecord['status'])} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg">{['Chờ xếp lớp','Đang học','Bảo lưu','Đã thôi học'].map(status => <option key={status}>{status}</option>)}</ReportSelect></label>
                </div>
              </fieldset>
              <fieldset className="border-t border-slate-100 pt-3 space-y-2"><legend className="font-semibold text-slate-800">Liên hệ phụ huynh</legend>
                <p className="text-[11px] text-slate-500">Nhập ít nhất một số điện thoại bố hoặc mẹ.</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="block text-slate-600">Họ tên bố<input type="text"  value={stdFatherName} onChange={e => setStdFatherName(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg" /></label><label className="block text-slate-600">Số điện thoại bố<input type="tel"  value={stdFatherPhone} onChange={e => setStdFatherPhone(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg" /></label><label className="block text-slate-600">Họ tên mẹ<input type="text"  value={stdMotherName} onChange={e => setStdMotherName(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg" /></label><label className="block text-slate-600">Số điện thoại mẹ<input type="tel"  value={stdMotherPhone} onChange={e => setStdMotherPhone(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg" /></label></div>
              </fieldset>
              <div className="flex flex-wrap gap-2">{Array.from(new Set([...stdDrafts.map(item => item.subject), stdSubject])).filter(subject=>Boolean(subject) && (!isAddingSubject || formSubjectOptions.some(item=>item.code===subject))).map(subject => <button type="button" key={subject} disabled={isReenrolling} onClick={() => selectStudentSubject(subject)} className="rounded-lg border border-orange-200 px-3 py-1 text-orange-700">{subjectName(subject)}</button>)}</div>
              {studentStudyFieldsLocked && <p className="text-xs text-amber-700">Vẫn được sửa thông tin cá nhân và thêm/sửa ca rảnh chưa gắn lớp. Chỉ cần dừng lớp trước khi bỏ ca đang có lớp; đổi trình độ hoặc mô hình cần đăng ký môn về Chờ xếp lớp.</p>}
              <StudentSchedulePicker lockedSlots={studentLockedSlots} occupiedSlots={otherSubjectOccupiedSlots} slots={activeTimeSlots} selected={stdSlots} onToggle={handleToggleSingleSlot} onRemove={handleRemoveSlotChip} onClear={handleClearAllSlots} />
              {editingStudentId && studentClassInfo(editingSubjectProfile)}
              {!studentStudyFieldsLocked && <ClassSuggestions model={stdModel} schedule={stdSlots} isChanging={Boolean(assignedClass(editingSubjectProfile))} items={findMatchingClassesForStudent(stdSubject, stdGrade, stdLevel, stdModel).filter(item => item.id !== assignedClass(editingSubjectProfile)?.id && (!editingStudentId || !item.studentIds.includes(editingStudentId)))} onAssign={handleSaveAndAssignToClass} />}
              <p className="text-xs text-slate-500">Mỗi môn có lịch và trạng thái riêng. Chọn lần lượt các môn để nhập đăng ký, sau đó lưu chung trên một mã học sinh.</p>
              {/* Nút hành động Footer */}
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsStudentModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 font-medium cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit" disabled={isSavingChanges}
                  className={editingStudentId ? 'px-4 py-2 rounded-lg bg-[#FF5C00] hover:bg-[#E05200] text-white font-semibold cursor-pointer disabled:opacity-50' : 'px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer disabled:opacity-50'}
                  title={editingStudentId ? 'Cập nhật hồ sơ và lịch đăng ký theo môn của học sinh này' : 'Lưu thông tin hồ sơ học sinh'}
                >
                  {isSavingChanges ? 'Đang lưu…' : editingStudentId ? 'Cập nhật hồ sơ' : 'Lưu hồ sơ'}
                </button>
                {(!editingStudentId || !assignedClass(editingSubjectProfile)) && <button
                  type="button"
                  disabled={isSavingChanges || !can("Tạo, sửa, xóa lớp và cập nhật link phòng học")} onClick={handleSaveAndCreateClass}
                  className={editingStudentId ? 'px-5 py-2 rounded-lg border border-orange-200 bg-white hover:bg-orange-50 text-orange-700 font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50' : 'px-5 py-2 rounded-lg bg-[#FF5C00] hover:bg-[#E05200] text-white font-bold shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50'}
                >
                  {stdModel === '1-1' ? (
                    <>
                      <PlusCircle className="w-4 h-4" />
                      <span>{editingStudentId ? 'Cập nhật & Tạo lớp 1-1' : 'Lưu & Tạo lớp 1-1'}</span>
                    </>
                  ) : (
                    <>
                      <PlusCircle className="w-4 h-4" />
                      <span>{editingStudentId ? 'Cập nhật & Tạo lớp' : 'Lưu & Tạo lớp'} {stdModel}</span>
                    </>
                  )}
                </button>}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: XEM CHI TIẾT HỒ SƠ HỌC SINH & PHỤ HUYNH ================= */}
      {viewingDetailStudent && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center font-bold">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-800">
                    Chi Tiết Hồ Sơ Học Sinh
                  </h3>
                  <div className="text-xs text-slate-400 font-mono">
                    Mã: {viewingDetailStudent.id} &bull; Lớp hiện tại: {assignedClass(viewingDetailStudent)?.code || 'Chưa xếp lớp'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingDetailStudent(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              {/* Thông tin học sinh */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 text-sm">
                    {viewingDetailStudent.name}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusColor(viewingDetailStudent.status)}`}>
                    {viewingDetailStudent.status}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-slate-600 pt-1 border-t border-slate-200/60">
                  <div>
                    <span className="text-slate-400">Khối lớp:</span>{' '}
                    <strong className="text-slate-700">{gradeName(viewingDetailStudent.grade)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Môn học:</span>{' '}
                    <strong className="text-slate-700">
                      {subjectName(viewingDetailStudent.subject)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Trình độ:</span>{' '}
                    <strong className="text-slate-700">{levelName(viewingDetailStudent.level)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Mô hình đào tạo:</span>{' '}
                    <strong className="text-slate-700">{viewingDetailStudent.model}</strong>
                  </div>
                </div>
              </div>

              {/* Thông tin liên hệ Phụ huynh (Đầy đủ cả Bố & Mẹ) */}
              <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                <div className="font-bold text-slate-800 flex items-center gap-1.5 text-xs uppercase tracking-wider text-indigo-700">
                  <PhoneCall className="w-4 h-4 text-indigo-600" />
                  <span>Thông tin liên hệ Phụ huynh</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* Bố */}
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-[11px] font-semibold text-slate-500 uppercase flex items-center justify-between">
                      <span>Bố</span>
                      {viewingDetailStudent.fatherPhone && (
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      )}
                    </div>
                    <div className="font-bold text-slate-800 text-xs mt-1">
                      {viewingDetailStudent.fatherName || 'Chưa cập nhật tên'}
                    </div>
                    <div className="font-mono text-xs text-indigo-600 mt-1 font-semibold flex items-center gap-1">
                      <Phone className="w-3 h-3 text-slate-400" />
                      <span>{viewingDetailStudent.fatherPhone || 'Chưa có SĐT'}</span>
                    </div>
                  </div>

                  {/* Mẹ */}
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-[11px] font-semibold text-slate-500 uppercase flex items-center justify-between">
                      <span>Mẹ</span>
                      {viewingDetailStudent.motherPhone && (
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      )}
                    </div>
                    <div className="font-bold text-slate-800 text-xs mt-1">
                      {viewingDetailStudent.motherName || 'Chưa cập nhật tên'}
                    </div>
                    <div className="font-mono text-xs text-indigo-600 mt-1 font-semibold flex items-center gap-1">
                      <Phone className="w-3 h-3 text-slate-400" />
                      <span>{viewingDetailStudent.motherPhone || 'Chưa có SĐT'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Khung ca học rảnh mong muốn */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="font-bold text-slate-700 flex items-center gap-1.5 text-xs">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  <span>Khung ca học mong muốn của học sinh:</span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {viewingDetailStudent.scheduleSlots && viewingDetailStudent.scheduleSlots.length > 0 ? (
                    viewingDetailStudent.scheduleSlots.map(slot => (
                      <span
                        key={slot}
                        className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700 font-mono text-[11px] font-medium"
                      >
                        {slot}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-400 italic">Chưa đăng ký ca rảnh</span>
                  )}
                </div>
              </div>

              {studentClassInfo(viewingDetailStudent)}
              <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <section className="space-y-2 mb-4"><h4 className="font-bold text-slate-800">Các đợt đăng ký học</h4>{(()=>{
                  const profile=studentProfiles.find(item=>item.id===viewingDetailStudent.id)||viewingDetailStudent;
                  const periods=[...(profile.registrationHistory||[]),...studentRegistrations(profile)].filter(row=>row.subject===viewingDetailStudent.subject);
                  return periods.map((row,index)=><div key={row.subject+'-'+(row.periodNumber||index)} className="rounded-lg border border-slate-200 p-3 text-xs"><div className="font-semibold">Đợt {row.periodNumber||index+1} · {row.registrationKind==='RETURNING'?'Đăng ký học lại':row.registrationKind==='ADDITIONAL'?'Đăng ký thêm môn':row.registrationKind==='FIRST'?'Đăng ký lần đầu':'Đăng ký trước nâng cấp'}</div><p className="mt-1">{row.registeredAt?new Date(row.registeredAt).toLocaleDateString('vi-VN',{timeZone:'Asia/Bangkok'}):'Chưa có ngày đăng ký'} · {row.status} · {levelName(row.level)} · {row.model}</p><p className="mt-1 text-slate-500">{row.scheduleSlots.join(', ')||'Chưa đăng ký lịch'}</p></div>);
                })()}</section>
                <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold text-slate-800">Lịch sử lớp học · {subjectName(viewingDetailStudent.subject)}</h4>
                  <ReportSelect aria-label="Môn xem lịch sử lớp học" value={viewingDetailStudent.subject} className="rounded-lg border border-slate-200 px-2 py-1 text-xs" onChange={event=>{
                    const profile=studentProfiles.find(item=>item.id===viewingDetailStudent.id) || viewingDetailStudent;
                    const selected=studentForSubject(profile,event.target.value);
                    if(selected)setViewingDetailStudent(selected);
                  }}>{studentRegistrations(studentProfiles.find(item=>item.id===viewingDetailStudent.id) || viewingDetailStudent).map(registration=><option key={registration.subject} value={registration.subject}>{subjectName(registration.subject)}</option>)}</ReportSelect>
                </div>
                <p className="text-xs text-slate-500">Chỉ hiển thị ghép, rời và chuyển lớp của môn đang chọn. Dòng hiện trạng ban đầu không xác nhận ngày ghép lịch sử.</p>
                <div role="region" aria-label="Lịch sử lớp học" tabIndex={0}><PaginatedList key={viewingDetailStudent.id+viewingDetailStudent.subject} className="space-y-2 max-h-72 overflow-y-auto overscroll-contain pr-2 print:max-h-none print:overflow-visible">{(() => {
                  const history=studentHistoryForSubject(studentProfiles.find(student=>student.id===viewingDetailStudent.id) || viewingDetailStudent,viewingDetailStudent.subject,classes);
                  return history?.length ? [...history].reverse().map(event=><div key={event.traceId} className="rounded-lg border border-slate-100 p-3 text-xs" data-sort-time={recordSortTime(event)}>
                    <div className="font-semibold">#{event.traceId} · {event.isBaseline ? 'Ghi nhận hiện trạng ban đầu' : !event.toClassId ? 'Rời lớp' : event.isInitial ? 'Ghép lớp lần đầu' : 'Chuyển / ghép lại lớp'}</div>
                    <div className="mt-1">{event.subject && <strong>{subjectName(event.subject)} · </strong>}{event.fromClassCode || 'Chưa xếp lớp'} → {event.toClassCode || 'Chưa xếp lớp'}</div>
                    <div className="mt-1 text-slate-500">{new Date(event.occurredAt).toLocaleString('vi-VN',{timeZone:'Asia/Bangkok',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})} · {event.actorName || 'Hệ thống'}</div>
                  </div>) : <p className="text-sm text-slate-500">Môn này chưa có lịch sử ghép/chuyển lớp.</p>;
                })()}</PaginatedList></div>
              </section>

              {/* Actions */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const st = viewingDetailStudent;
                    setViewingDetailStudent(null);
                    openEditStudent(st);
                  }}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Sửa thông tin</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewingDetailStudent(null)}
                  className="px-4 py-1.5 rounded-lg bg-slate-800 text-white hover:bg-slate-700 font-medium cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {viewingClass && <ClassDetailsModal item={viewingClass} students={students} categoryName={classCategoryName(viewingClass)} gradeName={gradeName(viewingClass.grade)} subjectName={subjectName(viewingClass.subject)} levelName={levelName(viewingClass.level)} onClose={() => setViewingClassId(null)} />}

      {/* ================= MODAL: KHỞI TẠO LỚP HỌC MỚI ================= */}
      {isClassModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-base text-slate-800">
                {editingClassId ? 'Sửa thông tin lớp học' : 'Khởi Tạo Lớp Học Mới'}
              </h3>
              <button disabled={savingClass} onClick={() => setIsClassModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveClassSubmit} className="mt-4 space-y-3.5 text-xs">
              {classSaveError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">Chưa lưu được lớp học: {classSaveError}. Thông tin bạn nhập vẫn được giữ để thử lại.</p>}
              <fieldset disabled={savingClass} className="min-w-0 space-y-5">
              {!editingClassId && <label className="block font-semibold text-slate-700">Năm học tạo lớp
                <ReportSelect aria-label="Năm học tạo lớp" value={clsSchoolYear} onChange={event => setClsSchoolYear(event.target.value)} className="block w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white">
                  {Array.from({ length: 12 }, (_, index) => 2020 + index).map(year => <option key={year} value={String(year)}>{year} - {year + 1}</option>)}
                </ReportSelect>
              </label>}
              {showClassWaitingStudents && (!editingClassId || can('Ghép học sinh vào lớp (Kiểm soát chặn vượt trần)')) && <section className="border border-orange-200 rounded-xl p-3 bg-orange-50/40 space-y-2">
                <div className="flex justify-between gap-2"><h4 className="font-semibold text-[#FF5C00]">Chọn học sinh chờ lớp</h4><span className="text-[11px] text-slate-500">Đã chọn: {clsSelectedStudentIds.length}/{models.find(item => item.code === clsModel)?.maxStudents || 0}</span></div>
                <p className="text-[11px] text-slate-500">{editingClassId ? 'Thêm học sinh có cùng môn, khối, mô hình và trình độ với lớp.' : 'Chọn học sinh đầu tiên để tự điền loại lớp, khối, môn, mô hình, trình độ, lịch đăng ký và mã lớp.'}</p>
                <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" /><input type="search" aria-label="Tìm học sinh chờ lớp theo tên hoặc mã" value={classStudentSearch} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} onChange={event => setClassStudentSearch(event.target.value)} placeholder="Tìm tên hoặc mã học sinh..." className="w-full rounded-lg border border-orange-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-orange-400" /></div>
                <div className="max-h-44 overflow-y-auto divide-y divide-orange-100 rounded-lg border border-orange-100 bg-white">
                  {visibleClassStudents.map(student => <label key={student.id + student.subject} className="p-2 flex items-start gap-2 hover:bg-orange-50 cursor-pointer">
                    <input type="checkbox" disabled={Boolean(editingClassId) && !clsSelectedStudentIds.includes(student.id) && clsSelectedStudentIds.length >= (editingClass?.maxStudents || 0)} checked={clsSelectedStudentIds.includes(student.id)} onChange={event => handleSelectClassStudent(student,event.target.checked)} className="mt-1 accent-[#FF5C00]" />
                    <div className="min-w-0"><p><strong>{student.name}</strong> <span className="text-slate-400">({student.id})</span></p><p className="text-[11px] text-slate-500">{gradeName(student.grade)} · {subjectName(student.subject)} · {levelName(student.level)} · {student.model}</p><p className="text-[10px] text-[#FF5C00]">{student.scheduleSlots.join(', ') || 'Chưa đăng ký khung giờ'}</p></div>
                  </label>)}
                  {!visibleClassStudents.length && <p role="status" className="p-3 text-slate-400">{classStudentSearch.trim() ? 'Không tìm thấy học sinh phù hợp.' : 'Không có học sinh chờ lớp.'}</p>}
                </div>
              </section>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mã lớp học (Môn_Trình độ_Năm học_Số thứ tự)</label>
                  <input
                    type="text"
                    readOnly
                    value={clsCode}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-100 font-mono text-[#FF5C00] font-bold focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tên lớp học <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={clsName}
                    onChange={e => setClsName(e.target.value)}
                    placeholder="Ví dụ: Toán Nền Tảng 2 - Lớp 3 (T3/T5)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#FF5C00]"
                  />
                </div>
              </div>

              <fieldset disabled={Boolean(editingClassId)} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="font-semibold text-slate-700">Loại lớp<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required value={clsCategory} onChange={event => { const category = teachingCategories.find(item => item.id === event.target.value); setClsCategory(event.target.value); setClsGrade(category?.options[0]?.id || ''); }} className="block w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white"><option value="">Chọn loại lớp</option>{teachingCategories.filter(item => item.status !== false || item.id === clsCategory).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</ReportSelect></label>
                <label className="font-semibold text-slate-700">Khối lớp<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required value={clsGrade} onChange={event => setClsGrade(event.target.value)} className="block w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white"><option value="">Chọn khối lớp</option>{teachingCategories.find(item => item.id === clsCategory)?.options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</ReportSelect></label>
                <label className="font-semibold text-slate-700">Môn học<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required value={clsSubject} onChange={event => setClsSubject(event.target.value)} className="block w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white">{subjects.filter(item => item.status || item.code === clsSubject).map(item => <option key={item.id} value={item.code}>{item.name}</option>)}</ReportSelect></label>
                <label className="font-semibold text-slate-700">Mô hình lớp<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required value={clsModel} onChange={event => setClsModel(event.target.value)} className="block w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white">{models.filter(item => !isTeachingModelParent(item.code) && (item.status || item.code === clsModel)).map(item => <option key={item.id} value={item.code}>{item.name}</option>)}</ReportSelect></label>
                <label className="font-semibold text-slate-700">Trình độ<span className="text-red-600" aria-hidden="true"> *</span><ReportSelect required value={clsLevel} onChange={event => setClsLevel(event.target.value)} className="block w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white">{levels.filter(item => item.status || item.code === clsLevel).map(item => <option key={item.id} value={item.code}>{item.name}</option>)}</ReportSelect></label>
                <label className="font-semibold text-slate-700">Trạng thái<ReportSelect value={clsStatus} onChange={event => setClsStatus(event.target.value as NonNullable<ClassItem['status']>)} className="block w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white">{classStatuses.map(value => <option key={value} value={value}>{classStatusLabel({status:value})}</option>)}</ReportSelect></label>
              </fieldset>

              {/* Link phòng học */}
              <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-100 space-y-2">
                <span className="font-bold text-blue-700 text-xs flex items-center gap-1.5">
                  <Video className="w-4 h-4" /> Đường dẫn phòng học trực tuyến cố định (Zoom/ClassIn)
                </span>
                <input
                  type="url"
                  value={clsRoomLink}
                  onChange={e => setClsRoomLink(e.target.value)}
                  placeholder="https://vuihoc.zoom.us/j/988776655 (Có thể để trống để nạp Excel sau)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#FF5C00] font-mono text-xs"
                />
              </div>

              {/* Lịch học & Giáo viên */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="font-semibold">Thời hạn lớp học{!editingClassId && <span className="text-red-600" aria-hidden="true"> *</span>}<ReportSelect required={!editingClassId} value={clsDurationId} onChange={event=>setClsDurationId(event.target.value)} className="block w-full mt-1 border rounded-lg p-2"><option value="">{editingClassId?'Chưa có thời hạn':'Chọn thời hạn'}</option><option value="CUSTOM">Ngày kết thúc tùy chỉnh</option>{durationEntries.filter(row=>row.status||row.id===clsDurationId).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</ReportSelect></label>
                <label className="font-semibold">Ngày kết thúc{clsDurationId==='CUSTOM' && <span className="text-red-600" aria-hidden="true"> *</span>}{clsDurationId==='CUSTOM'?<input type="date" required min={clsStartDate || undefined} value={clsCustomEndDate} onChange={event=>setClsCustomEndDate(event.target.value)} className="block w-full mt-1 border rounded-lg p-2"/>:<input type="text" readOnly value={classEndDate(clsStartDate,Number(selectedDuration?.code)).split('-').reverse().join('/')} className="block w-full mt-1 border rounded-lg bg-slate-50 p-2"/>}<span className="text-xs text-slate-500 font-normal">{clsDurationId==='CUSTOM'?'Chọn ngày kết thúc theo nhu cầu.':'Tự tính từ ngày bắt đầu và thời hạn.'} Không sinh buổi sau ngày này.</span></label>
              </div>
              <label className="block font-semibold text-slate-700">
                Ngày bắt đầu lớp học {!editingClassId && <span className="text-rose-500">*</span>}
                <input type="date" required={!editingClassId} readOnly={Boolean(editingClassId)} value={clsStartDate} onChange={event => setClsStartDate(event.target.value)}
                  className="block w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#FF5C00]" />
                <span className="mt-1 block text-xs font-normal text-slate-500">Lịch học bắt đầu từ ngày này; nếu chưa trùng thứ đã chọn, ca đầu tiên là ngày học kế tiếp.</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Thời gian học của lớp<span className="text-red-600" aria-hidden="true"> *</span></label>
                  <input
                    type="text"
                    required
                    readOnly={Boolean(editingClassId)} value={clsSchedule}
                    onChange={e => setClsSchedule(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-xs focus:outline-none focus:border-[#FF5C00]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-1">
                      <label className="block font-semibold text-slate-700">Giáo viên phụ trách</label>
                      {!editingClassId && <button
                        type="button"
                        aria-label="Ưu tiên giáo viên mới nhất"
                        aria-pressed={newestClassTeachersFirst}
                        title={newestClassTeachersFirst ? 'Đang xếp giáo viên mới nhất trước · Bấm để ưu tiên nhiều ca rảnh' : 'Xếp giáo viên mới nhất lên đầu'}
                        onClick={() => setNewestClassTeachersFirst(value => !value)}
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${newestClassTeachersFirst ? 'bg-orange-100 text-orange-700' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'}`}
                      ><ArrowDownWideNarrow className="h-3.5 w-3.5" /></button>}
                    </div>
                    {editingClassId ? null : eligibleTeachersForClass.length > 0 ? (
                      <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        ✓ Có {eligibleTeachersForClass.length} GV hợp lệ
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                        ✕ Không có GV phù hợp
                      </span>
                    )}
                  </div>

                  {editingClassId ? <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">{editingClass?.teacherName || 'Chưa phân công'}</p> : (
                  <ReportSelect
                    value={clsTeacher}
                    onChange={e => setClsTeacher(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border font-medium text-xs focus:outline-none transition-all ${
                      eligibleTeachersForClass.length === 0
                        ? 'border-amber-300 bg-amber-50 text-amber-900 cursor-not-allowed'
                        : 'border-slate-200 bg-white text-slate-700 focus:border-indigo-600'
                    }`}
                  >
                    {eligibleTeachersForClass.length === 0 ? (
                      <option value="" disabled>
                        -- Không tìm thấy giáo viên phù hợp --
                      </option>
                    ) : (
                      <>
                        <option value="" disabled>
                          -- Chọn giáo viên hợp lệ ({eligibleTeachersForClass.length}) --
                        </option>
                        {eligibleTeachersForClass.map(t => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.grades.join(', ')}){editingClassId && classes.find(item=>item.id===editingClassId)?.teacherId===t.id ? ' · Đang phụ trách' : ` - Còn ${t.freeSlots} ca rảnh${t.id===recommendedClassTeacher?.id?' · Đề xuất':''}`}
                          </option>
                        ))}
                      </>
                    )}
                  </ReportSelect>
                  )}

                  {/* THÔNG BÁO RÕ RÀNG KHI KHÔNG TÌM THẤY GIÁO VIÊN PHÙ HỢP */}
                  {!editingClassId && eligibleTeachersForClass.length === 0 && (
                    <div className="mt-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                      <div className="font-bold flex items-center gap-1.5 text-amber-800">
                        <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                        <span>Không tìm thấy giáo viên phù hợp</span>
                      </div>
                      <p className="text-[11px] text-amber-700 leading-relaxed">
                        Hệ thống đã rà soát và không có giáo viên nào thỏa mãn đồng thời:
                        <br />• Dạy môn: <strong>{subjectName(clsSubject)}</strong>
                        <br />• Phụ trách khối: <strong>{clsGrade}</strong>
                        <br />• Trống lịch theo ca: <strong>{clsSchedule || 'Chưa thiết lập'}</strong>
                      </p>
                      <div className="pt-0.5 text-[10px] text-slate-500 italic">
                        Vui lòng điều chỉnh môn, khối lớp hoặc phân công thêm giáo viên ở mục Hồ sơ Giáo viên.
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsClassModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 font-medium cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit" disabled={isSavingChanges}
                  className="px-5 py-2 rounded-lg bg-[#FF5C00] hover:bg-[#E05200] text-white font-semibold shadow-xs cursor-pointer"
                >
                  {savingClass
                    ? (editingClassId ? 'Đang cập nhật...' : 'Đang lưu...')
                    : (editingClassId ? 'Cập nhật lớp học' : 'Lưu lớp học')}
                </button>
              </div>
              </fieldset>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: PHÂN PHỐI HỌC LIỆU HÀNG LOẠT ================= */}
      {isBatchMaterialModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-base text-slate-800">{editingMaterialClassId ? 'Chỉnh Sửa Học Liệu' : 'Phân Phối Học Liệu Cho Các Lớp Học'}</h3>
                <p className="text-xs text-slate-400">{editingMaterialClassId ? 'Cập nhật nội dung học liệu của lớp trong tuần đã chọn' : 'Chọn kỳ học, loại lớp, khối/trình độ và các lớp nhận học liệu'}</p>
              </div>
              <button onClick={() => { setIsBatchMaterialModalOpen(false); setEditingMaterialClassId(null); }} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleExecuteBatchMaterials} className="mt-4 space-y-4 text-xs">
              {editingMaterialClassId ? <div className="rounded-xl border border-orange-100 bg-orange-50/50 p-3.5 text-slate-700">
                Đang chỉnh sửa học liệu của lớp <strong>{classes.find(item => item.id === editingMaterialClassId)?.name}</strong> trong <strong>{batchMonth} · {batchWeek}</strong>.
              </div> : <div className="rounded-xl border border-orange-100 bg-orange-50/50 p-3.5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Thời gian phân phối</span>
                  <div className="flex gap-1.5">
                    {([-1, 0, 1] as const).map(offset => {
                      const quickWeek = shiftTeachingWeek(offset);
                      return <button key={offset} type="button" onClick={() => applyBatchQuickWeek(offset)} className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${batchWeek === quickWeek.label ? 'border-orange-500 bg-orange-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-orange-50'}`}>
                        {offset === -1 ? 'Tuần trước' : offset === 0 ? 'Tuần hiện tại' : 'Tuần sau'}
                      </button>;
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tháng</label>
                  <ReportSelect
                    value={batchMonth}
                    onChange={e => {
                      const month = e.target.value;
                      const weeks = weeksForMonth(month);
                      setBatchMonth(month);
                      setBatchWeek(weeks[0] || '');
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold text-slate-800"
                  >
                    {batchMonths.map(month => <option key={month} value={month}>{month}</option>)}
                  </ReportSelect>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tuần học &amp; ngày thực tế</label>
                  <ReportSelect
                    value={batchWeek}
                    onChange={e => {
                      setBatchWeek(e.target.value);
                      const weekMonth = monthFromTeachingWeek(e.target.value);
                      if (weekMonth) setBatchMonth(weekMonth);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium text-slate-700"
                  >
                    {weeksForBatchMonth.map(w => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </ReportSelect>
                </div>
                </div>
              </div>}

              {editingMaterialClassId ? <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <span className="text-slate-500">Lớp nhận học liệu</span>
                <p className="mt-1 font-semibold text-slate-800">{classes.find(item => item.id === editingMaterialClassId)?.code} · {classes.find(item => item.id === editingMaterialClassId)?.name}</p>
              </div> : <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2">
                <label className="block font-semibold text-slate-700">
                  Loại lớp
                  <ReportSelect
                    value={batchCategoryId}
                    onChange={event => {
                      const categoryId = event.target.value;
                      const grades = activeTeachingCategories.find(category => category.id === categoryId)?.options.map(option => option.id) || [];
                      setBatchCategoryId(categoryId);
                      setBatchGradeIds(grades);
                      setBatchSelectedClassIds([]);
                    }}
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-normal text-slate-800"
                  >
                    <option value="">Chọn loại lớp</option>
                    {activeTeachingCategories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </ReportSelect>
                </label>
                <label className="block font-semibold text-slate-700">
                  Môn học
                  <ReportSelect value={batchSubject} onChange={event => { setBatchSubject(event.target.value); setBatchSelectedClassIds([]); }} required className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-normal text-slate-800">
                    <option value="">Chọn môn học</option>
                    {activeSubjects.map(subject => <option key={subject.id} value={subject.code}>{subject.name}</option>)}
                  </ReportSelect>
                </label>
                <div ref={batchGradeDropdownRef} className="relative">
                  <span className="block font-semibold text-slate-700">Lớp/khối trong loại lớp</span>
                  <button type="button" aria-expanded={isBatchGradeDropdownOpen} onClick={() => { setIsBatchGradeDropdownOpen(open => !open); setIsBatchLevelDropdownOpen(false); setIsBatchClassDropdownOpen(false); }} className="mt-1 flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-left font-normal text-slate-700">
                    <span>{batchGradeIds.length ? `${batchGradeIds.length} mục đã chọn` : 'Chọn lớp/khối'}</span><ChevronDown className="h-4 w-4" />
                  </button>
                  {isBatchGradeDropdownOpen && <div className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 bg-white p-3 shadow-xl">
                    <CheckboxFilterOptions
                      label="Lớp/khối"
                      values={batchGradeIds}
                      options={(activeTeachingCategories.find(category => category.id === batchCategoryId)?.options || []).map(option => ({ value: option.id, label: option.label }))}
                      onChange={values => {
                        setBatchGradeIds(values);
                        const eligibleIds = classes.filter(item =>
                          Boolean(batchCategoryId) &&
                          classCategoryId(item) === batchCategoryId &&
                          values.includes(item.grade) &&
                          batchLevelIds.includes(item.level) &&
                          item.subject === batchSubject
                        ).map(item => item.id);
                        setBatchSelectedClassIds(previous => previous.filter(id => eligibleIds.includes(id)));
                      }}
                    />
                  </div>}
                </div>
                <div ref={batchLevelDropdownRef} className="relative">
                  <span className="block font-semibold text-slate-700">Trình độ lớp</span>
                  <button type="button" aria-expanded={isBatchLevelDropdownOpen} onClick={() => { setIsBatchLevelDropdownOpen(open => !open); setIsBatchGradeDropdownOpen(false); setIsBatchClassDropdownOpen(false); }} className="mt-1 flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-left font-normal text-slate-700">
                    <span>{batchLevelIds.length ? `${batchLevelIds.length} trình độ đã chọn` : 'Chọn trình độ'}</span><ChevronDown className="h-4 w-4" />
                  </button>
                  {isBatchLevelDropdownOpen && <div className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 bg-white p-3 shadow-xl">
                    <CheckboxFilterOptions
                      label="Trình độ lớp"
                      values={batchLevelIds}
                      options={activeLevels.map(level => ({ value: level.code, label: level.name }))}
                      onChange={values => {
                        setBatchLevelIds(values);
                        const eligibleIds = classes.filter(item =>
                          Boolean(batchCategoryId) &&
                          classCategoryId(item) === batchCategoryId &&
                          batchGradeIds.includes(item.grade) &&
                          values.includes(item.level) &&
                          item.subject === batchSubject
                        ).map(item => item.id);
                        setBatchSelectedClassIds(previous => previous.filter(id => eligibleIds.includes(id)));
                      }}
                    />
                  </div>}
                </div>
                <div ref={batchClassDropdownRef} className="relative sm:col-span-2">
                  <span className="block font-semibold text-slate-700">Chọn lớp nhận học liệu ({batchSelectedClassIds.length} lớp)</span>
                  <button type="button" aria-expanded={isBatchClassDropdownOpen} onClick={() => { setIsBatchClassDropdownOpen(open => !open); setIsBatchGradeDropdownOpen(false); setIsBatchLevelDropdownOpen(false); }} className="mt-1 flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-left font-normal text-slate-700">
                    <span>{batchSelectedClassIds.length ? `${batchSelectedClassIds.length} lớp đã chọn` : 'Chọn một hoặc nhiều lớp'}</span><ChevronDown className="h-4 w-4" />
                  </button>
                  {isBatchClassDropdownOpen && <div className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 bg-white p-3 shadow-xl">
                    <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2 text-[11px]">
                      <span className="text-slate-500">{batchEligibleClasses.length} lớp phù hợp với tiêu chí đã chọn</span>
                      <div className="flex gap-3 font-semibold text-[#FF5C00]">
                        <button type="button" onClick={() => setBatchSelectedClassIds(batchEligibleClasses.map(item => item.id))}>Chọn tất cả</button>
                        <button type="button" onClick={() => setBatchSelectedClassIds([])}>Bỏ chọn</button>
                      </div>
                    </div>
                    <div className="max-h-48 space-y-1 overflow-y-auto">
                      {batchEligibleClasses.map(item => <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 hover:bg-orange-50">
                        <input type="checkbox" checked={batchSelectedClassIds.includes(item.id)} onChange={event => setBatchSelectedClassIds(previous => event.target.checked ? [...previous, item.id] : previous.filter(id => id !== item.id))} className="accent-[#FF5C00]" />
                        <span className="font-mono font-semibold text-[#FF5C00]">{item.code}</span><span className="text-slate-700">{item.name}</span>
                        <span className="ml-auto text-slate-400">{item.grade} · {levelName(item.level)}</span>
                      </label>)}
                      {!batchEligibleClasses.length && <p className="py-4 text-center text-slate-500">
                        {batchMatchingClasses.length
                          ? 'Có ' + batchMatchingClasses.length + ' lớp khớp bộ lọc nhưng chưa thể nhận học liệu: ' + batchExcludedReasons + '.'
                          : 'Không có lớp khớp đồng thời loại lớp, môn, khối và trình độ đã chọn. Hãy kiểm tra lại các bộ lọc.'}
                      </p>}
                    </div>
                  </div>}
                </div>
              </div>}

              {/* Buổi 1 & 2 */}
              <div className="space-y-3">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <span className="font-bold text-slate-800">Buổi 1 trong tuần:</span>
                  <input
                    type="text"
                    required
                    value={batchB1Title}
                    onChange={e => setBatchB1Title(e.target.value)}
                    placeholder="Tên bài học buổi 1..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="url"
                      required
                      value={batchB1Slide}
                      onChange={e => setBatchB1Slide(e.target.value)}
                      placeholder="Link Slide Drive..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                    />
                    <input
                      type="url"
                      value={batchB1Lms}
                      onChange={e => setBatchB1Lms(e.target.value)}
                      placeholder="Link bài tập LMS..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                    />
                  </div>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <span className="font-bold text-slate-800">Buổi 2 trong tuần:</span>
                  <input
                    type="text"
                    required
                    value={batchB2Title}
                    onChange={e => setBatchB2Title(e.target.value)}
                    placeholder="Tên bài học buổi 2..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="url"
                      required
                      value={batchB2Slide}
                      onChange={e => setBatchB2Slide(e.target.value)}
                      placeholder="Link Slide Drive..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                    />
                    <input
                      type="url"
                      value={batchB2Lms}
                      onChange={e => setBatchB2Lms(e.target.value)}
                      placeholder="Link bài tập LMS..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { setIsBatchMaterialModalOpen(false); setEditingMaterialClassId(null); }}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 font-medium cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit" disabled={isSavingChanges}
                  className="px-5 py-2 rounded-lg bg-[#FF5C00] hover:bg-[#E05200] text-white font-semibold shadow-xs cursor-pointer"
                >
                  {isSavingChanges ? 'Đang lưu…' : editingMaterialClassId ? 'Cập nhật học liệu' : 'Xác nhận lưu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: NHẬP LINK PHÒNG HÀNG LOẠT ================= */}
      {isImportRoomModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-base text-slate-800">Nhập Link Phòng Học (Excel/CSV)</h3>
                <p className="text-xs text-slate-400">Chỉ gán link vào những lớp hiện chưa có link phòng</p>
              </div>
              <button onClick={() => setIsImportRoomModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between">
                <div>
                  <div className="font-bold text-emerald-900">Mẫu Excel Lớp Chưa Có Link</div>
                  <div className="text-[11px] text-emerald-700">
                    Hiện có {classes.filter(c => !c.roomLink).length} lớp đang thiếu link phòng
                  </div>
                </div>
                <button
                  onClick={downloadRoomLinkTemplate}
                  className="px-3 py-1.5 bg-white border border-emerald-300 rounded-lg text-emerald-800 font-bold hover:bg-emerald-100 text-[11px] cursor-pointer"
                >
                  Tải file mẫu
                </button>
              </div>

              <div className="p-4 border border-dashed border-slate-300 rounded-xl bg-slate-50 text-center space-y-2">
                <FileSpreadsheet className="w-8 h-8 text-emerald-600 mx-auto" />
                <p className="font-semibold text-slate-700">Tải lên file Excel/CSV đã điền link phòng</p>
                <input type="file" accept=".csv,.xlsx" onChange={event => setRoomImportFile(event.target.files?.[0] || null)} className="block w-full text-xs text-slate-500" />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsImportRoomModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 font-medium cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  disabled={!can("Tạo, sửa, xóa lớp và cập nhật link phòng học") || !roomImportFile || roomImportBusy || isSavingChanges} onClick={handleImportRoomFile}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs cursor-pointer"
                >
                  {roomImportBusy ? 'Đang nhập…' : 'Bắt đầu nạp link phòng'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <FilterDrawer
        isOpen={isMaterialFilterOpen}
        onClose={() => setIsMaterialFilterOpen(false)}
        title="Bộ lọc Phân phối Học liệu"
        subtitle="Lọc theo thông tin lớp, danh mục, trạng thái và thời gian phân phối"
        activeCount={activeMaterialFilterCount}
        onReset={() => {
          setMaterialFilters({});
          setMaterialRange(workbenchRange(reportToday(),'week'));
        }}
        onApply={() => setIsMaterialFilterOpen(false)}
      >
        <div className="space-y-4 text-xs">
          {([
            ['Loại lớp', 'category'],
            ['Trình độ', 'level'],
            ['Môn học', 'subject'],
            ['Trạng thái học liệu', 'materialStatus']
          ] as [string, MaterialFilterKey][]).map(([label, key]) => (
            <section key={key} className="space-y-2 border-t border-slate-100 pt-3 first:border-t-0 first:pt-0">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-slate-700">{label}</h4>
                <button type="button" className="text-[#FF5C00]" onClick={() => setMaterialFilter(key, [])}>Xóa lọc</button>
              </div>
              <CheckboxFilterOptions label={label} values={materialFilters[key] || []} options={materialFilterOptions[key]} onChange={values => setMaterialFilter(key, values)} />
            </section>
          ))}
        </div>
      </FilterDrawer>

      {/* 1. DRAWER BỘ LỌC HỌC SINH (TAB 1) */}
      <FilterDrawer
        isOpen={isStudentFilterOpen}
        onClose={() => setIsStudentFilterOpen(false)}
        title="Bộ lọc Hồ sơ Học sinh"
        subtitle="Lọc theo khối lớp, môn học, mô hình ghép và trạng thái học tập"
        activeCount={studentColumns.filter(column=>column.values.length).length + Number(Boolean(stdSearch))}
        onReset={() => {
          setStdCodeFilter([]); setStdNameFilter([]); setStdClassFilter([]); setStdSlotFilter([]); setStdModelFilter([]); setStdLevelFilter([]);
          setStdGradeFilter([]);
          setStdSubjectFilter([]);
          setStdStatusFilter([]);
          setStdSearch('');setStdCategoryFilter([]);
          showToast('Đã đặt lại bộ lọc học sinh!', 'info');
        }}
        onApply={() => showToast('Đã áp dụng bộ lọc học sinh!', 'success')}
      >

        <div className="space-y-4 text-xs">{studentColumns.map(column=><section key={column.label} className="space-y-2 border-b border-slate-100 pb-3"><div className="font-semibold">{column.label}</div><CheckboxFilterOptions {...column}/></section>)}</div>
      </FilterDrawer>

      <FilterDrawer isOpen={isClassFilterOpen} onClose={() => setIsClassFilterOpen(false)} title="Bộ lọc Quản lý Lớp học" subtitle="Chọn nhiều giá trị trong từng trường" activeCount={Object.values(clsFilters).filter(values => values?.length).length + (clsSearch ? 1 : 0)} onReset={() => {setClsFilters({});setClsSearch('');}} onApply={() => setIsClassFilterOpen(false)}>
        <div className="space-y-4 text-xs"><label className="block font-semibold">Tìm kiếm<input value={clsSearch} onChange={event => setClsSearch(event.target.value)} className="w-full mt-1 p-2 rounded-lg border border-slate-200" placeholder="Mã lớp, tên lớp, giáo viên..." /></label>
          {([['Mã lớp','code'],['Tên lớp','name'],['Cấp học / lớp dạy','category'],['Khối lớp','grade'],['Môn học','subject'],['Mô hình','model'],['Trình độ','level'],['Lịch học','schedule'],['Sĩ số','occupancy'],['Trạng thái','status'],['Giáo viên','teacher']] as [string, ClassFilterKey][]).map(([label,key]) => <section key={key} className="space-y-2 border-t border-slate-100 pt-3"><div className="flex justify-between"><h4 className="font-semibold">{label}</h4><button type="button" className="text-[#FF5C00]" onClick={() => setClassFilter(key,[])}>Xóa lọc</button></div><CheckboxFilterOptions label={label} values={clsFilters[key] || []} options={classFilterOptions(key)} onChange={values => setClassFilter(key,values)} /></section>)}
        </div>
      </FilterDrawer>

    </div>
  );
};
