import React from 'react';
import type { TimeSlotItem } from '../types';
const days = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
export const StudentSchedulePicker: React.FC<{ slots: TimeSlotItem[]; selected: string[]; onToggle: (day: string, range: string) => void; onRemove: (slot: string) => void; onClear: () => void; disabled?:boolean; lockedSlots?:Record<string,string>; occupiedSlots?:Record<string,string> }> = ({ slots, selected, onToggle, onRemove, onClear, disabled=false, lockedSlots={}, occupiedSlots={} }) => <fieldset disabled={disabled} className="space-y-2 disabled:opacity-60">
  <div className="flex justify-between gap-2"><h4 className="font-semibold text-[#FF5C00]">Khung giờ học mong muốn</h4><button type="button" onClick={onClear} className="text-slate-500 hover:text-slate-800 text-[11px]">{Object.keys(lockedSlots).length?'Bỏ các ca chưa gắn lớp':'Bỏ chọn tất cả'}</button></div>
  <div className="overflow-x-auto rounded-lg border border-slate-200"><table className="w-full min-w-[480px] text-xs"><thead className="bg-slate-50"><tr><th className="text-left px-3 py-2 font-medium">Ca học</th>{days.map(day => <th key={day} className="px-2 py-2 font-medium">{day}</th>)}</tr></thead><tbody>
    {slots.map(slot => <tr key={slot.id} className="border-t border-slate-100"><td className="px-3 py-2"><span className="block text-slate-700">{slot.name}</span><span className="text-[10px] text-slate-500">{slot.timeRange}</span></td>{days.map(day => {
      const key=day+' ('+slot.timeRange+')',cls=lockedSlots[key],occupied=occupiedSlots[key];
      const isDisabled=Boolean(cls||occupied);
      const reason=cls?`Ca đang gắn với lớp ${cls}. Dừng lớp trước khi bỏ ca này.`:occupied?`Đã có lịch ở ${occupied}`:undefined;
      return <td key={day} className={`text-center p-2 ${occupied&&!cls?'bg-slate-100/90':''}`} title={reason}><input type="checkbox" disabled={isDisabled} aria-label={day + ' ' + slot.name + ' ' + slot.timeRange+(cls?' · Lớp '+cls:occupied?' · Đã có ở '+occupied:'')} checked={selected.includes(key)} onChange={() => onToggle(day, slot.timeRange)} className="w-4 h-4 accent-[#FF5C00] cursor-pointer disabled:cursor-not-allowed disabled:opacity-35" /></td>;
    })}</tr>)}
    {!slots.length && <tr><td colSpan={8} className="p-3 text-slate-500">Chưa có ca học đang hoạt động trong danh mục.</td></tr>}
  </tbody></table></div>
  <div className="flex flex-wrap gap-1.5">{selected.map(slot => <button key={slot} type="button" disabled={Boolean(lockedSlots[slot])} onClick={() => onRemove(slot)} title={lockedSlots[slot]?`Đang gắn lớp ${lockedSlots[slot]}. Dừng lớp trước khi bỏ ca.`:'Bỏ ca này'} className="px-2 py-1 rounded border border-orange-200 bg-orange-50 text-[10px] text-[#FF5C00] disabled:cursor-not-allowed">{slot}{lockedSlots[slot]?' · Lớp '+lockedSlots[slot]:' ×'}</button>)}{!selected.length && <span className="text-slate-400 text-[11px]">Chưa chọn khung giờ.</span>}</div>
</fieldset>;
