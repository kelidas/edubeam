/** How a diagram's value labels are placed and turned, the same for every diagram. */
export type ResultLabelMode = 'axis' | 'horizontal';
export type ResultLabelAnchor = 'start' | 'end' | 'middle';

/** What placing a label depends on besides the point it is for. */
export interface LabelSetting {
  fontSize: number;
  scale: number;
  mode: ResultLabelMode;
}

export function resultLabelOffset(setting: Pick<LabelSetting, 'fontSize' | 'scale'>, rawValue: number, nx: number, ny: number, factor = 0.45) {
  const offset = (setting.fontSize * factor) / setting.scale;
  const direction = Math.sign(rawValue) || 1;

  return [nx * direction * offset, ny * direction * offset];
}

export function resultLabelOrientation(
  mode: ResultLabelMode,
  rawValue: number,
  nx: number,
  ny: number,
  position: number,
  length: number,
  labelDx: number,
  tangentX: number,
  labelX: number,
  beamMidX: number
): { angle: number; anchor: ResultLabelAnchor } {
  if (mode === 'horizontal') {
    const endpointTolerance = 1e-6;
    const horizontalAnchor: ResultLabelAnchor =
      Math.abs(labelX - beamMidX) < 1e-6 ? (tangentX >= 0 ? 'start' : 'end') : labelX < beamMidX ? 'end' : 'start';

    if (position <= endpointTolerance) {
      return { angle: 0, anchor: horizontalAnchor };
    }

    if (Math.abs(position - length) <= endpointTolerance) {
      return { angle: 0, anchor: horizontalAnchor };
    }

    return { angle: 0, anchor: 'middle' as ResultLabelAnchor };
  }

  const direction = Math.sign(rawValue) || 1;
  const outwardX = nx * direction;
  const outwardY = ny * direction;
  let angle = (Math.atan2(ny * direction, nx * direction) * 180) / Math.PI;

  if (Math.abs(Math.abs(angle) - 90) < 1e-6) {
    angle = -90;
  } else if (angle > 90) {
    angle -= 180;
  } else if (angle <= -90) {
    angle += 180;
  }

  const angleRad = (angle * Math.PI) / 180;
  const localXWorldX = Math.cos(angleRad);
  const localXWorldY = Math.sin(angleRad);
  const anchor = localXWorldX * outwardX + localXWorldY * outwardY < 0 ? 'end' : 'start';

  return { angle, anchor };
}

/** Labels start a couple of pixels off the point they are for. */
export function labelAnchorOffset(anchor: ResultLabelAnchor, scale: number) {
  if (anchor === 'middle') return 0;
  return anchor === 'end' ? -2 / scale : 2 / scale;
}
