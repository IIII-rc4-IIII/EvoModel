import * as THREE from 'three';
import type { ComponentPinSpec } from '../types.ts';

export const LANCER_COMPONENT_PINS: ComponentPinSpec[] = [
  {
    id: 'engine-4b11',
    tag: 'POWERTRAIN',
    title: '4B11 2.0L DOHC MIVEC Inline-4',
    description:
      'All-aluminum transverse 16-valve engine with continuous variable valve timing (MIVEC) on both intake and exhaust cams, paired with a 5-speed transaxle and CV half-shafts.',
    anchor: [1.34, 0.72, 0.14],
    cameraPos: [2.45, 1.55, 1.45],
    cameraTarget: [1.36, 0.52, 0.0],
    suggestedXRay: 0.88,
    metrics: [
      { label: 'Displacement', value: '1,998 cc (86 × 86 mm)' },
      { label: 'Output', value: '110 kW (148 hp) @ 6,000' },
      { label: 'Torque', value: '197 Nm @ 4,200 RPM' },
      { label: 'Layout', value: 'Transverse FWD · 10.0:1' },
    ],
  },
  {
    id: 'intake-manifold',
    tag: 'INDUCTION',
    title: 'Front-Facing 4-Runner Intake & Cooling',
    description:
      'Signature reverse-flow 4B11 packaging places the curved composite intake runners directly behind the aluminum radiator for cool dense airflow, while routing exhaust cleanly out the firewall side.',
    anchor: [1.66, 0.56, -0.05],
    cameraPos: [2.75, 1.25, -0.95],
    cameraTarget: [1.58, 0.50, 0.0],
    suggestedXRay: 0.90,
    metrics: [
      { label: 'Intake Side', value: 'Front-Facing Composite' },
      { label: 'Throttle', value: 'Drive-by-Wire Electronic' },
      { label: 'Cooling', value: 'Aluminum Core + Dual Fans' },
      { label: 'Exhaust Header', value: 'Rear-Facing 4-into-1' },
    ],
  },
  {
    id: 'front-macpherson',
    tag: 'FRONT SUSPENSION',
    title: 'MacPherson Strut Coilover & A-Arm',
    description:
      'Sport-tuned independent front suspension featuring concentric helical coil springs, hydraulic dampers, stamped steel lower control arms, rack-and-pinion steering, and a 21 mm stabilizer bar.',
    anchor: [1.335, 0.58, 0.56],
    cameraPos: [2.25, 0.82, 1.85],
    cameraTarget: [1.32, 0.44, 0.45],
    suggestedXRay: 0.92,
    metrics: [
      { label: 'Architecture', value: 'MacPherson Strut + A-Arm' },
      { label: 'Front Sway Bar', value: '21 mm Solid Steel' },
      { label: 'Front Track', value: '1,530 mm' },
      { label: 'Brakes', value: '294 mm Vented Discs' },
    ],
  },
  {
    id: 'wheels-alloys',
    tag: 'WHEELS & BRAKES',
    title: '16" 5-Spoke OEM Alloys & Vented Discs',
    description:
      'Factory CJ Activ/VR 5-spoke silver aluminum wheels shod in 205/60R16 tires, housing 294 mm vented front brake rotors and sliding hydraulic calipers.',
    anchor: [1.335, 0.34, 0.85],
    cameraPos: [1.95, 0.58, 2.25],
    cameraTarget: [1.335, 0.34, 0.72],
    metrics: [
      { label: 'Rim Size', value: '16 × 6.5" 5-Spoke Alloy' },
      { label: 'Tire Spec', value: '205/60R16 (Ø 652 mm)' },
      { label: 'Bolt Pattern', value: '5 × 114.3 mm' },
      { label: 'Front / Rear Discs', value: '294 mm / 262 mm' },
    ],
  },
  {
    id: 'rear-multilink',
    tag: 'REAR SUSPENSION',
    title: 'Independent 4-Link Multi-Link Rear',
    description:
      'Subframe-mounted independent rear suspension with longitudinal trailing arms, upper camber arms, lower lateral control links, toe links, separate coil springs/dampers, and an 18 mm sway bar.',
    anchor: [-1.30, 0.48, 0.58],
    cameraPos: [-2.35, 0.82, 1.85],
    cameraTarget: [-1.30, 0.40, 0.38],
    suggestedXRay: 0.92,
    metrics: [
      { label: 'Architecture', value: 'Trailing-Arm Multi-Link' },
      { label: 'Rear Sway Bar', value: '18 mm Stabilizer' },
      { label: 'Wheelbase', value: '2,635 mm' },
      { label: 'Rear Track', value: '1,530 mm' },
    ],
  },
  {
    id: 'exhaust-fuel',
    tag: 'UNDERBODY',
    title: 'Stainless Exhaust & 59L Saddle Fuel Tank',
    description:
      'Full underbody stainless exhaust routing from the rear header through catalytic converter and center resonator to a rear-left muffler with chrome finisher, clearing the 59-litre under-seat tank.',
    anchor: [-1.72, 0.25, -0.52],
    cameraPos: [-3.15, 0.78, -1.65],
    cameraTarget: [-1.45, 0.30, -0.35],
    suggestedXRay: 0.90,
    metrics: [
      { label: 'Exit Layout', value: 'Single Rear-Left Chrome' },
      { label: 'Fuel Capacity', value: '59 Litres (Unleaded)' },
      { label: 'Ground Clearance', value: '140 mm' },
      { label: 'Body Length', value: '4,570 mm' },
    ],
  },
  {
    id: 'rhd-cockpit',
    tag: 'CABIN & AERO',
    title: 'RHD Cockpit & Activ/VR Sport Aero',
    description:
      'Australian Right-Hand Drive cabin featuring a 3-spoke steering wheel, twin-gauge binnacle, bolstered sport-cloth front buckets, paired externally with the Jet Fighter grille and raised rear wing.',
    anchor: [0.22, 0.98, 0.35],
    cameraPos: [1.55, 1.85, 2.25],
    cameraTarget: [0.05, 0.78, 0.10],
    suggestedXRay: 0.65,
    metrics: [
      { label: 'Configuration', value: 'Right-Hand Drive (AU)' },
      { label: 'Front Fascia', value: 'Chrome Jet Fighter + Fogs' },
      { label: 'Rear Aero', value: 'Raised Wing + LED 3rd Brake' },
      { label: 'Paint Code', value: 'D06 Lightning Blue Metallic' },
    ],
  },
];

interface PinDomState {
  visible: boolean;
  sx: number;
  sy: number;
}

export class CalloutPinManager {
  private readonly container: HTMLElement;
  private readonly pinButtons = new Map<string, HTMLButtonElement>();
  private readonly pinStates = new Map<string, PinDomState>();
  private readonly projected = new THREE.Vector3();
  private enabled = true;
  private lastContainerVisible: boolean | null = null;
  private readonly onSelect: (pin: ComponentPinSpec) => void;

  constructor(container: HTMLElement, onSelect: (pin: ComponentPinSpec) => void) {
    this.container = container;
    this.onSelect = onSelect;
    this.buildDomPins();
  }

  private buildDomPins(): void {
    this.container.innerHTML = '';
    LANCER_COMPONENT_PINS.forEach((pin, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'callout-pin';
      btn.dataset.pinId = pin.id;
      btn.setAttribute('aria-label', `Inspect ${pin.title}`);
      btn.innerHTML = `<span class="pin-dot">${idx + 1}</span><span class="pin-label">${pin.tag}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setActive(pin.id);
        this.onSelect(pin);
      });
      this.container.appendChild(btn);
      this.pinButtons.set(pin.id, btn);
      this.pinStates.set(pin.id, { visible: false, sx: Number.NaN, sy: Number.NaN });
    });
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.container.style.display = enabled ? 'block' : 'none';
    if (!enabled) {
      this.lastContainerVisible = false;
    }
  }

  public setActive(pinId: string | null): void {
    for (const [id, btn] of this.pinButtons) {
      btn.classList.toggle('is-active', id === pinId);
    }
  }

  public update(
    camera: THREE.Camera,
    carWorldMatrix: THREE.Matrix4,
    viewportW: number,
    viewportH: number,
    isDriving: boolean,
  ): void {
    const shouldShow = this.enabled && !isDriving;
    if (!shouldShow) {
      if (this.lastContainerVisible !== false) {
        this.lastContainerVisible = false;
        this.container.style.opacity = '0';
        this.container.style.pointerEvents = 'none';
      }
      return;
    }

    if (this.lastContainerVisible !== true) {
      this.lastContainerVisible = true;
      this.container.style.opacity = '1';
      this.container.style.pointerEvents = 'none';
    }

    for (const pin of LANCER_COMPONENT_PINS) {
      const btn = this.pinButtons.get(pin.id);
      const state = this.pinStates.get(pin.id);
      if (!btn || !state) continue;

      this.projected.set(pin.anchor[0], pin.anchor[1], pin.anchor[2]);
      this.projected.applyMatrix4(carWorldMatrix);
      this.projected.project(camera);

      const inFront = this.projected.z >= -1 && this.projected.z <= 1;
      const sx = (this.projected.x * 0.5 + 0.5) * viewportW;
      const sy = (-this.projected.y * 0.5 + 0.5) * viewportH;
      const inBounds = sx > 28 && sx < viewportW - 28 && sy > 52 && sy < viewportH - 86;

      if (inFront && inBounds) {
        const qx = Math.round(sx * 2) * 0.5;
        const qy = Math.round(sy * 2) * 0.5;
        if (!state.visible) {
          state.visible = true;
          btn.style.display = 'inline-flex';
          btn.style.pointerEvents = 'auto';
        }
        if (state.sx !== qx || state.sy !== qy) {
          state.sx = qx;
          state.sy = qy;
          btn.style.transform = `translate3d(${qx}px, ${qy}px, 0) translate(-50%, -50%)`;
        }
      } else if (state.visible) {
        state.visible = false;
        btn.style.display = 'none';
      }
    }
  }
}
