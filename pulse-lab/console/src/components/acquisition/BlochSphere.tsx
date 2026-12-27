import { useRef, useMemo, useState, useEffect, memo } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Line, Text } from "@react-three/drei";
import { DoubleSide, Vector3 } from "three";
import Panel from "../common/Panel";
import LearnButton from "../common/LearnButton";
import { useExperimentStore } from "../../stores/experimentStore";
import { isDemoMode } from "../../data/mockData";
import { SYNTHETIC_BLOCH_TRAJECTORY } from "../../data/realDataSnapshots";

function generateMockTrajectory(numPoints: number = 100): Vector3[] {
  if (SYNTHETIC_BLOCH_TRAJECTORY && SYNTHETIC_BLOCH_TRAJECTORY.length > 0) {
    return SYNTHETIC_BLOCH_TRAJECTORY.slice(0, numPoints).map(
      ([x, y, z]) => new Vector3(x, y, z)
    );
  }

  const points: Vector3[] = [];

  for (let i = 0; i < numPoints; i++) {
    const t = i / numPoints;

    const rabiAngle = t * Math.PI * 2.5;
    const decay = Math.exp(-t * 2);

    const theta = rabiAngle;
    const phi = t * Math.PI * 0.5;

    const x = Math.sin(theta) * Math.cos(phi) * decay;
    const y = Math.sin(theta) * Math.sin(phi) * decay;
    const z = Math.cos(theta) * decay + (1 - decay) * 1;

    points.push(new Vector3(x, y, z));
  }

  return points;
}

interface TrajectoryLineProps {
  points: Vector3[];
  progress: number; // 0-1, how much of trajectory to show
  color: string;
}

const TrajectoryLine = ({ points, progress, color }: TrajectoryLineProps) => {
  const visibleCount = Math.floor(points.length * progress);
  const visiblePoints = points.slice(0, visibleCount);
  
  if (visiblePoints.length < 2) return null;
  
  // Create fading trail effect
  const segments: JSX.Element[] = [];
  for (let i = 1; i < visiblePoints.length; i++) {
    const opacity = (i / visiblePoints.length) * 0.8 + 0.2;
    segments.push(
      <Line
        key={i}
        points={[visiblePoints[i - 1], visiblePoints[i]]}
        color={color}
        lineWidth={2}
        opacity={opacity}
        transparent
      />
    );
  }
  
  return <>{segments}</>;
};

interface BlochVectorProps {
  position: Vector3;
  color: string;
}

const BlochVector = ({ position, color }: BlochVectorProps) => {
  return (
    <group>
      <Line
        points={[[0, 0, 0], [position.x, position.y, position.z]]}
        color={color}
        lineWidth={4}
      />
      <mesh position={position}>
        <sphereGeometry args={[0.08, 16, 16]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} />
      </mesh>
    </group>
  );
};

const BlochSphereGeometry = () => {
  // Equator circle
  const equatorPoints = useMemo(() => {
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 64; i++) {
      const phi = (i / 64) * Math.PI * 2;
      pts.push([Math.cos(phi), Math.sin(phi), 0]);
    }
    return pts;
  }, []);

  // Meridian circles
  const meridians = useMemo(() => {
    const result: [number, number, number][][] = [];
    for (let m = 0; m < 4; m++) {
      const phi = (m / 4) * Math.PI;
      const pts: [number, number, number][] = [];
      for (let i = 0; i <= 64; i++) {
        const theta = (i / 64) * Math.PI * 2;
        pts.push([
          Math.sin(theta) * Math.cos(phi),
          Math.sin(theta) * Math.sin(phi),
          Math.cos(theta),
        ]);
      }
      result.push(pts);
    }
    return result;
  }, []);

  return (
    <group>
      {/* Transparent sphere */}
      <mesh>
        <sphereGeometry args={[1, 32, 32]} />
        <meshStandardMaterial
          color="#ffffff"
          transparent
          opacity={0.05}
          side={DoubleSide}
        />
      </mesh>

      {/* Equator */}
      <Line points={equatorPoints} color="#555555" lineWidth={1.5} />

      {/* Meridians */}
      {meridians.map((pts, i) => (
        <Line key={`meridian-${i}`} points={pts} color="#333333" lineWidth={1} />
      ))}

      {/* Axes */}
      <Line points={[[-1.3, 0, 0], [1.3, 0, 0]]} color="#ff6b6b" lineWidth={1.5} />
      <Line points={[[0, -1.3, 0], [0, 1.3, 0]]} color="#4ecdc4" lineWidth={1.5} />
      <Line points={[[0, 0, -1.3], [0, 0, 1.3]]} color="#ffe66d" lineWidth={1.5} />

      {/* Labels */}
      <Text position={[1.5, 0, 0]} fontSize={0.15} color="#ff6b6b">X</Text>
      <Text position={[0, 1.5, 0]} fontSize={0.15} color="#4ecdc4">Y</Text>
      <Text position={[0, 0, 1.35]} fontSize={0.15} color="#ffe66d">|0⟩</Text>
      <Text position={[0, 0, -1.35]} fontSize={0.15} color="#ffe66d">|1⟩</Text>
      <Text position={[1.15, 0, 0.1]} fontSize={0.1} color="#888888">|+⟩</Text>
      <Text position={[-1.15, 0, 0.1]} fontSize={0.1} color="#888888">|-⟩</Text>
    </group>
  );
};

interface AnimatedSceneProps {
  trajectory: Vector3[];
  isPlaying: boolean;
  progress: number;
  setProgress: React.Dispatch<React.SetStateAction<number>>;
  speed: number;
}

const AnimatedScene = ({ trajectory, isPlaying, progress, setProgress, speed }: AnimatedSceneProps) => {
  useFrame((_, delta) => {
    if (isPlaying) {
      setProgress((prev: number) => {
        const next = prev + delta * speed * 0.3;
        return next > 1 ? 0 : next;
      });
    }
  });

  const currentPosition = useMemo(() => {
    const idx = Math.floor(progress * (trajectory.length - 1));
    return trajectory[idx] || new Vector3(0, 0, 1);
  }, [trajectory, progress]);

  return (
    <>
      <BlochSphereGeometry />
      <TrajectoryLine points={trajectory} progress={progress} color="#76b900" />
      <BlochVector position={currentPosition} color="#76b900" />
    </>
  );
};

/**
 * 3D Bloch sphere visualization for single-qubit state evolution.
 *
 * @returns Bloch sphere panel.
 */
const BlochSphere = () => {
  const populations = useExperimentStore((state) => state.populations);
  const numQubits = populations.length || 4;

  const [selectedQubit, setSelectedQubit] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [showTrajectory, setShowTrajectory] = useState(true);

  // Generate mock trajectory for selected qubit
  const trajectory = useMemo(() => {
    return generateMockTrajectory(100);
  }, [selectedQubit]);

  return (
    <Panel title="Bloch Sphere" synthetic={isDemoMode()} actions={<LearnButton topic="bloch_sphere" />}>
      {/* Controls */}
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        {numQubits > 1 && (
          <>
            <span className="text-xs text-[var(--muted)]">Qubit:</span>
            {Array.from({ length: Math.min(numQubits, 8) }, (_, i) => (
              <button
                key={i}
                onClick={() => setSelectedQubit(i)}
                className={`text-xs px-2 py-1 rounded ${
                  selectedQubit === i
                    ? "bg-[var(--accent)] text-black"
                    : "border border-[var(--border)] text-[var(--muted)]"
                }`}
              >
                Q{i}
              </button>
            ))}
            <span className="mx-1 text-[var(--border)]">|</span>
          </>
        )}
        
        <button
          onClick={() => setIsPlaying(!isPlaying)}
          className="text-xs px-3 py-1 rounded bg-[var(--accent)] text-black font-bold"
        >
          {isPlaying ? "⏸" : "▶"}
        </button>
        
        <button
          onClick={() => { setProgress(0); setIsPlaying(false); }}
          className="text-xs px-2 py-1 rounded border border-[var(--border)] text-[var(--muted)]"
        >
          ⏮
        </button>

        <label className="flex items-center gap-1 text-xs">
          <input
            type="checkbox"
            checked={showTrajectory}
            onChange={(e) => setShowTrajectory(e.target.checked)}
            className="accent-[var(--accent)]"
          />
          Trail
        </label>

        <select
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
          className="text-xs bg-[var(--panel)] border border-[var(--border)] rounded px-1 py-0.5"
        >
          <option value={0.25}>0.25x</option>
          <option value={0.5}>0.5x</option>
          <option value={1}>1x</option>
          <option value={2}>2x</option>
        </select>
      </div>

      {/* Progress slider */}
      <div className="flex items-center gap-2 mb-2">
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={progress}
          onChange={(e) => { setProgress(Number(e.target.value)); setIsPlaying(false); }}
          className="flex-1 h-1 accent-[var(--accent)]"
        />
        <span className="text-xs font-mono text-[var(--muted)] w-12">
          {(progress * 100).toFixed(0)}%
        </span>
      </div>

      {/* 3D Canvas */}
      <div className="h-64 rounded-lg overflow-hidden bg-[var(--bg)] border border-[var(--border)]">
        <Canvas camera={{ position: [2.2, 1.5, 2.2], fov: 45 }}>
          <ambientLight intensity={0.4} />
          <pointLight position={[10, 10, 10]} intensity={0.6} />
          <pointLight position={[-10, -10, -10]} intensity={0.3} />
          
          <AnimatedScene
            trajectory={showTrajectory ? trajectory : []}
            isPlaying={isPlaying}
            progress={progress}
            setProgress={setProgress}
            speed={speed}
          />
          
          <OrbitControls
            enableZoom={true}
            enablePan={false}
            minDistance={2}
            maxDistance={6}
          />
        </Canvas>
      </div>

      <div className="mt-2 flex justify-between text-[10px] text-[var(--muted)]">
        <span>Drag to rotate • Scroll to zoom</span>
        <span>Mock trajectory: Rabi + T₂ decay</span>
      </div>
    </Panel>
  );
};

export default memo(BlochSphere);
