// 7-DoF 机械臂关节表（原 Onshape 坐标：Z 轴向上，单位 mm）
// own: 这个关节直接带动的零件（节点名 p<n>）；下游关节的零件也会跟着转
// limit: 单侧限位（度），默认 90；Infinity = 可无限旋转
export const ARM_JOINTS = [
  { name: 'J1 base yaw', pivot: [0, 0, 104],      axis: [0, 0, 1],              own: [56, 2, 20, 24, 60], limit: Infinity },  // 360°
  { name: 'J2 shoulder', pivot: [-13, 0, 156],    axis: [0, 1, 0],              own: [28, 58] },
  { name: 'J3 elbow',    pivot: [-48, 0, 232],    axis: [0, 1, 0],              own: [14, 36, 38] },
  { name: 'J4 forearm',  pivot: [-57, 1.7, 259],  axis: [-0.254, -0.03, 0.967], own: [40, 66] },
  { name: 'J5 wrist',    pivot: [-100, 0.5, 270], axis: [0.96, 0, 0.26],        own: [4, 30] },
  { name: 'J6 wrist 2',  pivot: [-85, 46.5, 366], axis: [-0.17, -0.76, 0.63],   own: [48, 50, 32, 16, 64] },
  { name: 'J7 gripper',  pivot: [-90.6, 80, 422], axis: [-0.96, -0.02, -0.27],          own: [18, 34, 68, 12, 62, 42, 46, 54, 10, 22] },
];
// Z-up(mm) → three.js Y-up(m)
import { Vector3 } from 'three';
export const zup = (v, dir = false) => new Vector3(v[0], v[2], -v[1]).multiplyScalar(dir ? 1 : 0.001);
