import * as THREE from 'three';

function createPolishedConcreteTexture(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Clean uniform dry-satin architectural slate base (zero blotchy puddle contrast!)
  cCtx.fillStyle = '#e6e9f0';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, size, size);

  let seed = 987654;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const colorPalette = [
    'rgba(222, 224, 227, 0.08)',
    'rgba(230, 232, 235, 0.08)',
    'rgba(238, 240, 243, 0.08)',
    'rgba(244, 246, 249, 0.08)',
  ];
  const roughPalette = [
    'rgba(208, 208, 208, 0.08)',
    'rgba(218, 218, 218, 0.08)',
    'rgba(228, 228, 228, 0.08)',
    'rgba(236, 236, 236, 0.08)',
  ];
  for (let p = 0; p < 4; p++) {
    cCtx.fillStyle = colorPalette[p];
    rCtx.fillStyle = roughPalette[p];
    cCtx.beginPath();
    rCtx.beginPath();
    for (let i = 0; i < 180; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 4 + rand() * 14;
      cCtx.moveTo(x + r, y);
      cCtx.arc(x, y, r, 0, Math.PI * 2);
      rCtx.moveTo(x + r, y);
      rCtx.arc(x, y, r, 0, Math.PI * 2);
    }
    cCtx.fill();
    rCtx.fill();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(8, 8);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(8, 8);

  return { map, roughnessMap };
}

function createSoftContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);

  // Soft underbody contact AO + darker patches right beneath all 4 tire contact points
  const bodyGrad = ctx.createRadialGradient(256, 128, 30, 256, 128, 228);
  bodyGrad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  bodyGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.45)');
  bodyGrad.addColorStop(0.85, 'rgba(0, 0, 0, 0.14)');
  bodyGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, 512, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a high-dynamic-range studio PMREM environment map with overhead
 * rectangular LED softbox strips for sharp automotive clearcoat reflections.
 */
export function buildShowroomEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#161c28');

  // 360-degree soft architectural cyclorama horizon bounce band so vertical doors, bumpers & arches glow in rich Lightning Blue!
  const horizonCyclorama = new THREE.Mesh(
    new THREE.CylinderGeometry(9.5, 9.5, 2.8, 48, 1, true),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.58, 0.66, 0.82),
      side: THREE.BackSide,
    }),
  );
  horizonCyclorama.position.y = 1.35;
  envScene.add(horizonCyclorama);

  // Soft studio floor bounce in PMREM
  const envFloor = new THREE.Mesh(
    new THREE.CircleGeometry(9.5, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.20, 0.23, 0.30) }),
  );
  envFloor.rotation.x = -Math.PI / 2;
  envScene.add(envFloor);

  // 3 long overhead rectangular studio softbox strips (crisp clearcoat reflection bands matching Mockup 1!)
  const softboxMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.65, 2.80, 3.10) });
  for (const zPos of [-2.35, 0, 2.35]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 1.05), softboxMat);
    strip.position.set(0, 4.6, zPos);
    strip.rotation.x = Math.PI / 2;
    envScene.add(strip);
  }

  // Broad side softboxes for sculpted Katana shoulder & wheel-arch flare highlights
  const sideRimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 1.35, 1.95) });
  const rimL = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 1.65), sideRimMat);
  rimL.position.set(0, 1.75, -6.2);
  envScene.add(rimL);

  const rimR = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 1.65), sideRimMat);
  rimR.position.set(0, 1.75, 6.2);
  rimR.rotation.y = Math.PI;
  envScene.add(rimR);

  // Front & rear key panels to illuminate the chrome Jet Fighter grille, 3-chamber headlights & dual-ring taillights
  const frontFill = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 2.0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.55, 1.68, 1.92) }),
  );
  frontFill.position.set(6.5, 1.7, 0);
  frontFill.rotation.y = -Math.PI / 2;
  envScene.add(frontFill);

  const rearFill = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 2.0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.35, 1.48, 1.72) }),
  );
  rearFill.position.set(-6.5, 1.7, 0);
  rearFill.rotation.y = Math.PI / 2;
  envScene.add(rearFill);

  const envRT = pmrem.fromScene(envScene, 0.025);
  pmrem.dispose();
  return envRT.texture;
}

export class ShowroomEnvironment {
  public readonly group = new THREE.Group();
  public readonly turntableGroup = new THREE.Group();
  public readonly contactShadow: THREE.Mesh;

  private readonly glowRingMaterial: THREE.MeshBasicMaterial;

  constructor(_isMobile: boolean) {
    this.group.name = 'DarkLuxuryShowroom';
    const { map, roughnessMap } = createPolishedConcreteTexture();

    // Main architectural dark charcoal concrete studio floor
    const studioFloor = new THREE.Mesh(
      new THREE.CircleGeometry(24, 64),
      new THREE.MeshStandardMaterial({
        color: '#171b23',
        map,
        roughnessMap,
        roughness: 0.68,
        metalness: 0.06,
        envMapIntensity: 0.26,
      }),
    );
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.position.y = -0.008;
    studioFloor.receiveShadow = true;
    this.group.add(studioFloor);

    // Circular brushed dark slate turntable platter (dry architectural satin finish!)
    const platter = new THREE.Mesh(
      new THREE.CylinderGeometry(3.25, 3.32, 0.02, 72),
      new THREE.MeshStandardMaterial({
        color: '#1e232e',
        map,
        roughnessMap,
        roughness: 0.56,
        metalness: 0.08,
        envMapIntensity: 0.32,
      }),
    );
    platter.position.y = -0.011;
    platter.receiveShadow = true;
    this.turntableGroup.add(platter);

    // Crisp brushed titanium outer turntable ring + subtle inner expansion joint ring
    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.27, 0.018, 12, 96),
      new THREE.MeshStandardMaterial({
        color: '#8f98a8',
        metalness: 0.92,
        roughness: 0.24,
      }),
    );
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.y = 0.002;
    this.turntableGroup.add(outerRing);

    this.glowRingMaterial = new THREE.MeshBasicMaterial({
      color: '#3b82f6',
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    });
    const glowRing = new THREE.Mesh(
      new THREE.RingGeometry(3.29, 3.34, 96),
      this.glowRingMaterial,
    );
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = 0.001;
    this.turntableGroup.add(glowRing);

    this.group.add(this.turntableGroup);

    // Soft grounded contact AO shadow directly under the car (moves with car in showroom & road!)
    const shadowTex = createSoftContactShadowTexture();
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 2.35),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      }),
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.005;

    // Dark cylindrical architectural studio backdrop + vertical acoustic wall ribs
    const studioWall = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 16, 7.5, 48, 1, true),
      new THREE.MeshStandardMaterial({
        color: '#11141a',
        roughness: 0.85,
        metalness: 0.1,
        side: THREE.BackSide,
      }),
    );
    studioWall.position.y = 3.6;
    this.group.add(studioWall);

    // Architectural dark ceiling & 3 overhead glowing rectangular LED softbox light panels
    const ceiling = new THREE.Mesh(
      new THREE.CircleGeometry(16.2, 48),
      new THREE.MeshStandardMaterial({ color: '#0a0c10', roughness: 0.9 }),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 4.65;
    this.group.add(ceiling);

    const softboxFaceMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#f0f5ff',
      emissiveIntensity: 1.55,
      roughness: 0.2,
    });
    const softboxFrameMat = new THREE.MeshStandardMaterial({
      color: '#181c22',
      roughness: 0.5,
      metalness: 0.6,
    });
    const housingGeom = new THREE.BoxGeometry(7.6, 0.10, 1.02);
    const panelGeom = new THREE.PlaneGeometry(7.4, 0.90);
    for (const zPos of [-2.35, 0, 2.35]) {
      const housing = new THREE.Mesh(housingGeom, softboxFrameMat);
      housing.position.set(0, 4.48, zPos);
      this.group.add(housing);

      const panel = new THREE.Mesh(panelGeom, softboxFaceMat);
      panel.rotation.x = Math.PI / 2;
      panel.position.set(0, 4.42, zPos);
      this.group.add(panel);
    }
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public setAccentColor(hex: string): void {
    this.glowRingMaterial.color.set(hex);
  }
}
