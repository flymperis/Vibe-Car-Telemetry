import React from 'react';

export default function TachometerGauge({ rpm = 0, speed = 0, throttle = 0, load = 0, isLive = false }) {
  const maxRpm = 7000;
  const clampedRpm = Math.max(0, Math.min(maxRpm, Number(rpm) || 0));
  const clampedSpeed = Math.max(0, Math.round(Number(speed) || 0));

  // Arc math: 240 degree sweep from 150deg to 390deg
  const cx = 140;
  const cy = 140;
  const r = 112;
  const startAngle = 150;
  const sweepAngle = 240;

  const polar = (angleDeg, radius = r) => {
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad)
    };
  };

  const arcPath = (fromDeg, toDeg, radius = r) => {
    const start = polar(fromDeg, radius);
    const end = polar(toDeg, radius);
    const largeArc = toDeg - fromDeg > 180 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  };

  const ratio = clampedRpm / maxRpm;
  const currentAngle = startAngle + ratio * sweepAngle;
  const redlineStart = startAngle + (5800 / maxRpm) * sweepAngle;
  const activeColor = clampedRpm >= 5800 ? '#EF4444' : clampedRpm >= 4200 ? '#F59E0B' : '#38BDF8';

  const ticks = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="relative flex flex-col items-center justify-center">
      <svg viewBox="0 0 280 245" className="w-full max-w-[300px] select-none">
        {/* Background track */}
        <path
          d={arcPath(startAngle, startAngle + sweepAngle)}
          fill="none"
          stroke="#1D2430"
          strokeWidth="16"
          strokeLinecap="round"
        />

        {/* Redline zone hint */}
        <path
          d={arcPath(redlineStart, startAngle + sweepAngle)}
          fill="none"
          stroke="rgba(239, 68, 68, 0.28)"
          strokeWidth="16"
          strokeLinecap="round"
        />

        {/* Active RPM arc */}
        {clampedRpm > 40 && (
          <path
            d={arcPath(startAngle, currentAngle)}
            fill="none"
            stroke={activeColor}
            strokeWidth="16"
            strokeLinecap="round"
            style={{ transition: 'stroke-dashoffset 180ms ease, stroke 180ms ease' }}
          />
        )}

        {/* Scale ticks & numbers */}
        {ticks.map((t) => {
          const deg = startAngle + (t / 7) * sweepAngle;
          const p1 = polar(deg, r - 14);
          const p2 = polar(deg, r - 22);
          const lbl = polar(deg, r - 35);
          const isRed = t >= 6;
          return (
            <g key={t}>
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={isRed ? '#EF4444' : '#4B5768'}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <text
                x={lbl.x}
                y={lbl.y + 4}
                textAnchor="middle"
                className="font-mono-num"
                fontSize="11"
                fontWeight="600"
                fill={isRed ? '#EF4444' : '#7C8A9E'}
              >
                {t}
              </text>
            </g>
          );
        })}

        {/* Center digital speed readout */}
        <text
          x={cx}
          y={cy + 6}
          textAnchor="middle"
          className="font-mono-num"
          fontSize="54"
          fontWeight="700"
          fill="#F1F5F9"
        >
          {clampedSpeed}
        </text>
        <text
          x={cx}
          y={cy + 27}
          textAnchor="middle"
          fontSize="11"
          fontWeight="600"
          letterSpacing="2"
          fill="#6E7B8B"
        >
          KM/H
        </text>

        {/* RPM sub-readout */}
        <rect
          x={cx - 56}
          y={cy + 46}
          width="112"
          height="28"
          rx="6"
          fill="#0F1318"
          stroke="#242C38"
          strokeWidth="1"
        />
        <text
          x={cx}
          y={cy + 64}
          textAnchor="middle"
          className="font-mono-num"
          fontSize="13"
          fontWeight="600"
          fill={isLive ? activeColor : '#8B97A8'}
        >
          {Math.round(clampedRpm).toLocaleString('en-US')} RPM
        </text>
      </svg>

      {/* Throttle & Engine Load micro bars */}
      <div className="mt-1 grid w-full max-w-[280px] grid-cols-2 gap-3 text-xs">
        <div>
          <div className="mb-1 flex justify-between text-[#8B97A8]">
            <span>Throttle</span>
            <span className="font-mono-num text-[#E6EDF3]">{Math.round(throttle || 0)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#1B222C]">
            <div
              className="h-full rounded-full bg-amber-500 transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(0, throttle || 0))}%` }}
            />
          </div>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-[#8B97A8]">
            <span>Engine Load</span>
            <span className="font-mono-num text-[#E6EDF3]">{Math.round(load || 0)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#1B222C]">
            <div
              className="h-full rounded-full bg-sky-400 transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(0, load || 0))}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
