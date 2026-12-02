import { memo } from 'react';

const SeatTile = memo(function SeatTile({ rollNumber, studentId, studentName, isPresent, onToggle }) {
  const tooltip = [rollNumber ? `Roll ${rollNumber}` : '', studentId, studentName]
    .filter(Boolean)
    .join(' • ');

  return (
    <button
      type="button"
      className={`seat-tile px-1 py-1.5 ${isPresent ? 'seat-present' : 'seat-absent'}`}
      onClick={onToggle}
      title={tooltip}
      aria-label={`${tooltip} - ${isPresent ? 'Present' : 'Absent'}`}
      aria-pressed={isPresent}
    >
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
  );
});

export default SeatTile;
