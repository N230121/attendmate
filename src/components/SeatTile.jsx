import { memo, useState, useRef } from 'react';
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
  const lastPointerType = useRef('mouse');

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

  function handlePointerDown(e) {
    lastPointerType.current = e.pointerType || 'mouse';
  }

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

  function handleTileClick() {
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
      className="relative"
      onPointerDown={handlePointerDown}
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
            className="absolute top-1 right-1 px-1 rounded text-[0.58rem] font-extrabold leading-tight"
            style={{
              background:
                hours === 3
                  ? 'rgba(16, 185, 129, 0.35)'
                  : hours === 2
                  ? 'rgba(99, 102, 241, 0.35)'
                  : 'rgba(245, 158, 11, 0.35)',
              color:
                hours === 3 ? '#6ee7b7' : hours === 2 ? '#c7d2fe' : '#fde68a',
              border: '1px solid rgba(255, 255, 255, 0.18)',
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
          className="absolute left-1/2 -translate-x-1/2 bottom-0.5 z-30 flex items-center gap-1 p-1 rounded-lg shadow-2xl"
          style={{
            background: '#0f172a',
            border: '1px solid rgba(99, 102, 241, 0.5)',
            boxShadow: '0 10px 25px rgba(0, 0, 0, 0.65)',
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
                className="w-6 h-6 sm:w-6 sm:h-6 rounded text-xs font-extrabold cursor-pointer transition-all flex items-center justify-center border-none"
                style={{
                  background: active
                    ? 'linear-gradient(135deg, var(--color-accent-start), var(--color-accent-end))'
                    : 'rgba(51, 65, 85, 0.85)',
                  color: active ? '#ffffff' : '#e2e8f0',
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
              className="w-5 h-6 rounded text-[10px] font-bold cursor-pointer flex items-center justify-center border-none"
              style={{
                background: 'rgba(239, 68, 68, 0.25)',
                color: '#fca5a5',
              }}
              title="Mark Absent (0 hrs)"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
});

export default SeatTile;
