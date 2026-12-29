import { memo, useState } from 'react';
import { LAB_HOUR_OPTIONS } from '../lib/constants';
import { X } from 'lucide-react';

const SeatTile = memo(function SeatTile({
  rollNumber,
  studentId,
  studentName,
  sessionType = 'class',
  hours = 0,
  isPickerOpen = false,
  onOpenPicker,
  onClosePicker,
  onToggleClass,
  onSelectHours,
}) {
  const [hovered, setHovered] = useState(false);

  const isLab = sessionType === 'lab';
  const isPresent = hours > 0;
  const showHourPicker = isLab && (hovered || isPickerOpen);

  const tooltip = [
    rollNumber ? `Roll ${rollNumber}` : '',
    studentId,
    studentName,
    isLab && isPresent ? `${hours} hr${hours > 1 ? 's' : ''}` : '',
  ]
    .filter(Boolean)
    .join(' • ');

  function handlePointerEnter(e) {
    if (isLab && e.pointerType === 'mouse') {
      setHovered(true);
    }
  }

  function handlePointerLeave(e) {
    if (isLab && e.pointerType === 'mouse') {
      setHovered(false);
    }
  }

  function handleTileClick(e) {
    e.stopPropagation();

    if (!isLab) {
      onToggleClass?.();
      return;
    }

    if (isPickerOpen) {
      onClosePicker?.();
    } else {
      onOpenPicker?.();
    }
  }

  function handlePickHour(e, h) {
    e.stopPropagation();
    onSelectHours?.(h);
    setHovered(false);
    onClosePicker?.();
  }

  return (
    <div
      data-lab-seat="true"
      className={`relative ${showHourPicker ? 'z-30' : 'z-0'}`}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <button
        type="button"
        className={`seat-tile px-1 py-1.5 ${isPresent ? 'seat-present' : 'seat-absent'}`}
        onClick={handleTileClick}
        title={tooltip}
        aria-label={`${tooltip} - ${isPresent ? `Present${isLab ? ` (${hours} hours)` : ''}` : 'Absent'}`}
        aria-pressed={isPresent}
      >
        {/* Lab hours badge */}
        {isLab && isPresent && (
          <span
            className="absolute top-1 right-1 px-1.5 py-0.5 rounded-md text-[0.68rem] font-extrabold leading-none"
            style={{
              background:
                hours === 3
                  ? 'rgba(16, 185, 129, 0.35)'
                  : hours === 2
                  ? 'rgba(99, 102, 241, 0.4)'
                  : 'rgba(245, 158, 11, 0.38)',
              color:
                hours === 3 ? '#6ee7b7' : hours === 2 ? '#e0e7ff' : '#fde68a',
              border: '1px solid rgba(255, 255, 255, 0.22)',
            }}
          >
            {hours}h
          </span>
        )}

        <span className="text-base sm:text-lg font-extrabold leading-none">{rollNumber}</span>
        {studentId && (
          <span
            className="text-[0.58rem] font-mono leading-tight mt-0.5 truncate w-full text-center"
            style={{ opacity: 0.85 }}
          >
            {studentId}
          </span>
        )}
        {studentName && (
          <span
            className="text-[0.58rem] leading-tight truncate w-full text-center"
            style={{ opacity: 0.72 }}
          >
            {studentName.split(' ')[0]}
          </span>
        )}
      </button>

      {/* Lab Hours Picker (1 / 2 / 3) on hover (laptop) or click/tap (mobile) */}
      {showHourPicker && (
        <div
          data-lab-seat="true"
          className="absolute left-1/2 -translate-x-1/2 -bottom-2 z-40 flex items-center gap-1.5 p-1.5 rounded-xl shadow-2xl"
          style={{
            background: '#0f172a',
            border: '1.5px solid rgba(99, 102, 241, 0.65)',
            boxShadow: '0 12px 28px rgba(0, 0, 0, 0.75)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {LAB_HOUR_OPTIONS.map((h) => {
            const active = hours === h;
            return (
              <button
                key={h}
                type="button"
                onClick={(e) => handlePickHour(e, h)}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg text-sm sm:text-base font-extrabold cursor-pointer transition-all flex items-center justify-center border-none"
                style={{
                  background: active
                    ? 'linear-gradient(135deg, var(--color-accent-start), var(--color-accent-end))'
                    : 'rgba(51, 65, 85, 0.9)',
                  color: active ? '#ffffff' : '#f1f5f9',
                }}
                title={`Mark ${h} hour${h > 1 ? 's' : ''}`}
              >
                {h}
              </button>
            );
          })}
          {isPresent && (
            <button
              type="button"
              onClick={(e) => handlePickHour(e, 0)}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg text-xs font-bold cursor-pointer flex items-center justify-center border-none"
              style={{
                background: 'rgba(239, 68, 68, 0.28)',
                color: '#fca5a5',
              }}
              title="Mark Absent (0 hrs)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
});

export default SeatTile;
