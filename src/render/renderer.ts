import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { BoardState, PlayerColor } from '../game/types';
import { PLAYER_COLORS } from '../game/types';

interface BallMesh {
  mesh: THREE.Mesh;
  targetPos: THREE.Vector3;
  currentScale: number;
  targetScale: number;
  glowIntensity: number;
  baseY: number;
  swivelPhase: number;
  swivelSpeed: number;
}

interface CellGroup {
  balls: BallMesh[];
  glowSprite: THREE.Sprite | null;
  threshold: number;
}

export class Renderer {
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private boardGroup: THREE.Group;
  private ballGroup: THREE.Group;
  private gridLines: THREE.LineSegments | null = null;
  private cellGroups: Map<string, CellGroup> = new Map();
  private raycaster: THREE.Raycaster = new THREE.Raycaster();
  private mouse: THREE.Vector2 = new THREE.Vector2();
  private boardSize: number = 7;
  private cellSize: number = 1;
  private ballRadius: number = 0.3;
  private amoledMode: boolean = false;
  private animationCallbacks: (() => void)[] = [];
  private hoverCell: { x: number; y: number } | null = null;
  private hoverIndicator: THREE.Mesh | null = null;
  private selectedCell: { x: number; y: number } | null = null;
  private selectedIndicator: THREE.Mesh | null = null;
  private disposed = false;

  constructor(container: HTMLElement) {
    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0a0f);

    // Camera - orthographic for clean grid view
    const aspect = container.clientWidth / container.clientHeight;
    const frustumSize = 10;
    this.camera = new THREE.OrthographicCamera(
      frustumSize * aspect / -2,
      frustumSize * aspect / 2,
      frustumSize / 2,
      frustumSize / -2,
      0.1,
      1000
    );
    this.camera.position.set(0, 10, 0);
    this.camera.lookAt(0, 0, 0);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);

    // Post-processing
    this.composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(container.clientWidth, container.clientHeight),
      0.8,  // strength
      0.4,  // radius
      0.6   // threshold
    );
    this.composer.addPass(this.bloomPass);

    // Groups
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);
    this.ballGroup = new THREE.Group();
    this.scene.add(this.ballGroup);

    // Lighting
    const ambientLight = new THREE.AmbientLight(0x222233, 0.5);
    this.scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(5, 10, 5);
    this.scene.add(directionalLight);

    const pointLight = new THREE.PointLight(0x4488ff, 0.3, 50);
    pointLight.position.set(0, 5, 0);
    this.scene.add(pointLight);

    // Create hover indicator
    this.createHoverIndicator();

    // Handle resize
    window.addEventListener('resize', () => this.onResize(container));
    this.onResize(container);
  }

  private createHoverIndicator() {
    const geometry = new THREE.RingGeometry(0.35, 0.45, 32);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
    });
    this.hoverIndicator = new THREE.Mesh(geometry, material);
    this.hoverIndicator.rotation.x = -Math.PI / 2;
    this.hoverIndicator.position.y = 0.01;
    this.hoverIndicator.visible = false;
    this.scene.add(this.hoverIndicator);
  }

  private createSelectedIndicator() {
    if (this.selectedIndicator) {
      this.scene.remove(this.selectedIndicator);
    }
    const geometry = new THREE.RingGeometry(0.4, 0.5, 32);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
    });
    this.selectedIndicator = new THREE.Mesh(geometry, material);
    this.selectedIndicator.rotation.x = -Math.PI / 2;
    this.selectedIndicator.position.y = 0.02;
    this.scene.add(this.selectedIndicator);
  }

  setAmoledMode(enabled: boolean) {
    this.amoledMode = enabled;
    this.scene.background = new THREE.Color(enabled ? 0x000000 : 0x0a0a0f);
    
    // Update grid line color for better visibility in AMOLED mode
    if (this.gridLines) {
      const material = this.gridLines.material as THREE.LineBasicMaterial;
      material.color = new THREE.Color(enabled ? 0x555555 : 0x333344);
      material.opacity = enabled ? 0.8 : 0.5;
    }
  }

  setBoardSize(size: number) {
    this.boardSize = size;
    this.cellSize = 8 / size;
    this.ballRadius = this.cellSize * 0.35;
    this.rebuildGrid();
  }

  private rebuildGrid() {
    // Clear existing grid
    if (this.gridLines) {
      this.boardGroup.remove(this.gridLines);
      this.gridLines.geometry.dispose();
      (this.gridLines.material as THREE.Material).dispose();
    }

    // Create grid lines
    const points: THREE.Vector3[] = [];
    const halfSize = (this.boardSize * this.cellSize) / 2;

    for (let i = 0; i <= this.boardSize; i++) {
      const pos = -halfSize + i * this.cellSize;
      // Horizontal lines
      points.push(new THREE.Vector3(-halfSize, 0, pos));
      points.push(new THREE.Vector3(halfSize, 0, pos));
      // Vertical lines
      points.push(new THREE.Vector3(pos, 0, -halfSize));
      points.push(new THREE.Vector3(pos, 0, halfSize));
    }

    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color: this.amoledMode ? 0x444444 : 0x333344,
      transparent: true,
      opacity: this.amoledMode ? 0.7 : 0.5,
    });
    this.gridLines = new THREE.LineSegments(geometry, material);
    this.boardGroup.add(this.gridLines);
  }

  getCellFromScreen(mouseX: number, mouseY: number, container: HTMLElement): { x: number; y: number } | null {
    this.mouse.x = (mouseX / container.clientWidth) * 2 - 1;
    this.mouse.y = -(mouseY / container.clientHeight) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const intersection = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(plane, intersection);

    if (!intersection) return null;

    const halfSize = (this.boardSize * this.cellSize) / 2;
    const gridX = Math.floor((intersection.x + halfSize) / this.cellSize);
    const gridY = Math.floor((intersection.z + halfSize) / this.cellSize);

    if (gridX >= 0 && gridX < this.boardSize && gridY >= 0 && gridY < this.boardSize) {
      return { x: gridX, y: gridY };
    }
    return null;
  }

  setHoverCell(cell: { x: number; y: number } | null) {
    this.hoverCell = cell;
    if (cell && this.hoverIndicator) {
      const halfSize = (this.boardSize * this.cellSize) / 2;
      const worldX = -halfSize + (cell.x + 0.5) * this.cellSize;
      const worldZ = -halfSize + (cell.y + 0.5) * this.cellSize;
      this.hoverIndicator.position.set(worldX, 0.01, worldZ);
      this.hoverIndicator.visible = true;
    } else if (this.hoverIndicator) {
      this.hoverIndicator.visible = false;
    }
  }

  setSelectedCell(cell: { x: number; y: number } | null) {
    this.selectedCell = cell;
    if (cell) {
      this.createSelectedIndicator();
      const halfSize = (this.boardSize * this.cellSize) / 2;
      const worldX = -halfSize + (cell.x + 0.5) * this.cellSize;
      const worldZ = -halfSize + (cell.y + 0.5) * this.cellSize;
      if (this.selectedIndicator) {
        this.selectedIndicator.position.set(worldX, 0.02, worldZ);
        this.selectedIndicator.visible = true;
      }
    } else if (this.selectedIndicator) {
      this.selectedIndicator.visible = false;
    }
  }

  updateBoard(board: BoardState) {
    // Clear existing balls
    this.cellGroups.forEach((group) => {
      group.balls.forEach((ball) => {
        this.ballGroup.remove(ball.mesh);
        ball.mesh.geometry.dispose();
        (ball.mesh.material as THREE.Material).dispose();
      });
    });
    this.cellGroups.clear();

    const halfSize = (this.boardSize * this.cellSize) / 2;

    for (let y = 0; y < board.size; y++) {
      for (let x = 0; x < board.size; x++) {
        const cell = board.cells[y][x];
        if (!cell || cell.count === 0) continue;

        const worldX = -halfSize + (x + 0.5) * this.cellSize;
        const worldZ = -halfSize + (y + 0.5) * this.cellSize;

        const colorInfo = this.getPlayerColor(cell.owner!);
        const key = `${x},${y}`;

        // Calculate threshold for this cell
        const isCorner = (x === 0 || x === board.size - 1) && (y === 0 || y === board.size - 1);
        const isEdge = x === 0 || x === board.size - 1 || y === 0 || y === board.size - 1;
        const threshold = isCorner ? 2 : isEdge ? 3 : 4;

        if (!this.cellGroups.has(key)) {
          this.cellGroups.set(key, { balls: [], glowSprite: null, threshold });
        }
        const group = this.cellGroups.get(key)!;

        // Add balls in a spiral pattern
        for (let i = 0; i < cell.count; i++) {
          const angle = (i / Math.max(cell.count, 1)) * Math.PI * 2;
          const radius = cell.count > 1 ? this.ballRadius * 0.6 : 0;
          const offsetX = Math.cos(angle) * radius;
          const offsetZ = Math.sin(angle) * radius;
          const offsetY = i * this.ballRadius * 0.3;

          const geometry = new THREE.SphereGeometry(this.ballRadius, 32, 32);
          const material = new THREE.MeshStandardMaterial({
            color: new THREE.Color(colorInfo.hex),
            emissive: new THREE.Color(colorInfo.emissive),
            emissiveIntensity: 0.5,
            metalness: 0.3,
            roughness: 0.4,
          });

          const mesh = new THREE.Mesh(geometry, material);
          mesh.position.set(worldX + offsetX, this.ballRadius + offsetY, worldZ + offsetZ);
          mesh.scale.setScalar(0); // Start at 0 for animation

          this.ballGroup.add(mesh);

          group.balls.push({
            mesh,
            targetPos: mesh.position.clone(),
            currentScale: 0,
            targetScale: 1,
            glowIntensity: 0.5,
            baseY: this.ballRadius + offsetY,
            swivelPhase: Math.random() * Math.PI * 2,
            swivelSpeed: 1.0,
          });
        }
      }
    }
  }

  private getPlayerColor(owner: number): { hex: string; emissive: string; name: string } {
    const colors: PlayerColor[] = ['cyan', 'magenta', 'yellow', 'green', 'orange', 'blue'];
    return PLAYER_COLORS[colors[owner % colors.length]];
  }

  animateExplosion(cells: { x: number; y: number }[], duration: number = 800) {
    const startTime = Date.now();
    const halfSize = (this.boardSize * this.cellSize) / 2;

    // Calculate directions for each cell to neighbors
    const directions = [
      [-1, 0], [1, 0], [0, -1], [0, 1], // up, down, left, right
    ];

    const animate = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);

      cells.forEach((cell, cellIndex) => {
        const key = `${cell.x},${cell.y}`;
        const group = this.cellGroups.get(key);
        if (!group) return;

        group.balls.forEach((ball, ballIndex) => {
          const delay = cellIndex * 80;
          const ballProgress = Math.max(0, Math.min(1, (elapsed - delay) / (duration - delay)));

          if (ballProgress > 0) {
            // Easing function for smooth motion
            const easeOutCubic = 1 - Math.pow(1 - ballProgress, 3);
            
            // Scale up then down (explosion effect)
            const scalePhase = ballProgress < 0.3 
              ? ballProgress / 0.3 
              : 1 - (ballProgress - 0.3) / 0.7;
            const scale = 1 + easeOutCubic * scalePhase * 0.8;
            ball.mesh.scale.setScalar(scale);

            // Move balls outward in directions
            const neighborIndex = ballIndex % directions.length;
            const [dx, dy] = directions[neighborIndex];
            const moveDistance = this.cellSize * 0.3 * easeOutCubic;
            
            ball.mesh.position.x = ball.targetPos.x + dx * moveDistance;
            ball.mesh.position.z = ball.targetPos.z + dy * moveDistance;
            ball.mesh.position.y = ball.baseY + Math.sin(ballProgress * Math.PI) * 0.3;

            // Increase glow during explosion
            const material = ball.mesh.material as THREE.MeshStandardMaterial;
            material.emissiveIntensity = 0.5 + easeOutCubic * 2.5;
          }
        });
      });

      if (progress < 1) {
        requestAnimationFrame(animate);
      }
    };

    animate();
  }

  onAnimate(callback: () => void) {
    this.animationCallbacks.push(callback);
  }

  start(container: HTMLElement) {
    const animate = () => {
      if (this.disposed) return;
      requestAnimationFrame(animate);

      const time = Date.now() * 0.001;

      // Animate balls
      this.cellGroups.forEach((group, key) => {
        const [x, y] = key.split(',').map(Number);
        
        group.balls.forEach((ball, ballIndex) => {
          // Smooth scale animation
          ball.currentScale += (ball.targetScale - ball.currentScale) * 0.1;
          ball.mesh.scale.setScalar(ball.currentScale);

          // Calculate proximity to detonation (0 = far, 1 = about to explode)
          // We need to get the current count from the board, but we don't have direct access
          // So we'll use the number of balls in this cell as a proxy
          const cellCount = group.balls.length;
          const proximity = cellCount / group.threshold;
          
          // Swivel speed increases as we get closer to detonation
          // At 1 sphere in corner (threshold 2), swivel speed = 1.0
          // At 1 sphere in middle (threshold 4), swivel speed = 1.0
          // The key is: corners at 1 ball should feel same as middle at 3 balls
          const normalizedProximity = (cellCount - 1) / (group.threshold - 1);
          ball.swivelSpeed = 1.0 + normalizedProximity * 3.0;
          
          // Add swivel motion
          const swivelAmount = 0.05 + normalizedProximity * 0.15;
          const swivel = Math.sin(time * ball.swivelSpeed + ball.swivelPhase) * swivelAmount;
          
          // Apply swivel to Y position (bobbing up and down)
          ball.mesh.position.y = ball.baseY + swivel;
          
          // Add slight rotation for more dynamic feel
          ball.mesh.rotation.y += 0.01 * ball.swivelSpeed;
          
          // Increase glow intensity as we approach detonation
          const material = ball.mesh.material as THREE.MeshStandardMaterial;
          material.emissiveIntensity = 0.5 + normalizedProximity * 0.5;
        });
      });

      // Run custom animation callbacks
      this.animationCallbacks.forEach(cb => cb());

      this.composer.render();
    };

    animate();
  }

  private onResize(container: HTMLElement) {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const aspect = width / height;

    const frustumSize = 10;
    this.camera.left = frustumSize * aspect / -2;
    this.camera.right = frustumSize * aspect / 2;
    this.camera.top = frustumSize / 2;
    this.camera.bottom = frustumSize / -2;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
  }

  dispose() {
    this.disposed = true;
    this.renderer.dispose();
    this.composer.dispose();
  }
}