// A floor plan in three dimensions: the bodies that the surface names, drawn by three.js. A pointer
// turns it; nothing is changed here.

import { useModel } from "@statewalker/core.shell.browser";
import { Button } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { ArrowDownToLine, Maximize, RotateCcw, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  AmbientLight,
  Box3,
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Spherical,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Solid } from "../src/plan.js";
import type { PlanModel } from "../src/views.js";

const COLORS = { wall: "#e7e1d6", door: "#b9854f", floor: "#dfe4ea" } as const;

class Stage {
  readonly #renderer = new WebGLRenderer({ antialias: true });
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(40, 1, 10, 100_000);
  readonly #controls: OrbitControls;
  readonly #sun = new DirectionalLight("#ffffff", 2.4);
  #house = new Group();
  #placed = false;
  #box = new Box3();
  #frame = 0;

  constructor(readonly host: HTMLElement) {
    host.append(this.#renderer.domElement);
    this.#renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
    this.#renderer.shadowMap.enabled = true;
    this.#scene.background = new Color("#f4f6f8");
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(2048, 2048);
    this.#scene.add(this.#house, new AmbientLight("#ffffff", 1.3), this.#sun, this.#sun.target);
    this.#controls = new OrbitControls(this.#camera, this.#renderer.domElement);
    // never from under the floor
    this.#controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.#controls.addEventListener("change", () => this.draw());
  }

  /** Drawn once for all that changes until the next picture, and not while nothing does. */
  draw(): void {
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0;
      this.#renderer.render(this.#scene, this.#camera);
    });
  }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.#renderer.setSize(w, h);
    this.#camera.aspect = w / h;
    this.#camera.updateProjectionMatrix();
    this.draw();
  }

  show(solids: readonly Solid[]): void {
    this.#clear();
    for (const { id, kind, x, y, z, w, h, d, angle, color } of solids) {
      const paint = new MeshStandardMaterial({ roughness: 0.9 });
      // a colour that three.js doesn't know is one of ours
      paint.color.set(COLORS[kind]);
      if (color && /^#[\da-f]{6}$/i.test(color)) paint.color.set(color);
      const body = new Mesh(new BoxGeometry(w, h, d), paint);
      body.position.set(x, kind === "floor" ? y - h / 2 : y, z);
      body.rotation.y = angle;
      body.castShadow = kind !== "floor";
      body.receiveShadow = true;
      body.name = id;
      this.#house.add(body);
    }
    this.#box = new Box3().setFromObject(this.#house);
    if (!this.#box.isEmpty()) this.#look(this.#box);
    this.draw();
  }

  /** Goes around the house, and over it; `near`: how much of the way to it is left. */
  go({ around = 0, over = 0, near = 1 }: { around?: number; over?: number; near?: number }): void {
    const { target, maxPolarAngle } = this.#controls;
    const from = new Spherical().setFromVector3(this.#camera.position.clone().sub(target));
    from.theta += around;
    from.phi = Math.max(0.01, Math.min(maxPolarAngle, from.phi - over));
    from.radius = Math.max(50, Math.min(50_000, from.radius * near));
    this.#camera.position.setFromSpherical(from).add(target);
    this.#controls.update();
    this.draw();
  }

  /** All of it, as it was seen first. */
  whole(): void {
    this.#placed = false;
    if (!this.#box.isEmpty()) this.#look(this.#box);
    this.draw();
  }

  /** The light goes with the house; where the person looks from stays as it is. */
  #look(box: Box3): void {
    const middle = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3()).length();
    this.#sun.target.position.copy(middle);
    this.#sun.position.copy(middle).add(new Vector3(-0.5, 1, 0.35).multiplyScalar(size));
    const { camera } = this.#sun.shadow;
    Object.assign(camera, { left: -size, right: size, top: size, bottom: -size, far: size * 3 });
    camera.updateProjectionMatrix();
    if (this.#placed) return;
    this.#placed = true;
    this.#controls.target.copy(middle);
    this.#camera.position.copy(middle).add(new Vector3(0.35, 0.95, 0.9).multiplyScalar(size));
    this.#controls.update();
  }

  #clear(): void {
    for (const body of [...this.#house.children] as Mesh[]) {
      body.geometry.dispose();
      (body.material as MeshStandardMaterial).dispose();
      this.#house.remove(body);
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.#frame);
    this.#clear();
    this.#controls.dispose();
    this.#renderer.dispose();
    // a page has only so many pictures of this kind
    this.#renderer.forceContextLoss();
    this.#renderer.domElement.remove();
  }
}

const STEP = Math.PI / 12;
const CLOSER = 0.8;
const KEYS: Record<string, (stage: Stage) => void> = {
  ArrowLeft: (stage) => stage.go({ around: -STEP }),
  ArrowRight: (stage) => stage.go({ around: STEP }),
  ArrowUp: (stage) => stage.go({ over: STEP }),
  ArrowDown: (stage) => stage.go({ over: -STEP }),
  "+": (stage) => stage.go({ near: CLOSER }),
  "=": (stage) => stage.go({ near: CLOSER }),
  "-": (stage) => stage.go({ near: 1 / CLOSER }),
  Home: (stage) => stage.whole(),
};
const BUTTONS = [
  { label: "turnLeft", Icon: RotateCcw, does: KEYS.ArrowLeft },
  { label: "turnRight", Icon: RotateCw, does: KEYS.ArrowRight },
  { label: "above", Icon: ArrowDownToLine, does: (stage: Stage) => stage.go({ over: Math.PI }) },
  { label: "closer", Icon: ZoomIn, does: KEYS["+"] },
  { label: "farther", Icon: ZoomOut, does: KEYS["-"] },
  { label: "whole", Icon: Maximize, does: KEYS.Home },
] as const;

export default function Model({ client, surfaceId }: ComponentProps) {
  const {
    title,
    solids,
    problem,
    left,
    labels,
    failed: cant,
  } = useModel(client, surfaceId) as unknown as PlanModel;
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!host.current) return;
    let made: Stage;
    try {
      made = new Stage(host.current);
    } catch {
      // the browser draws nothing in three dimensions
      setFailed(true);
      return;
    }
    const resized = new ResizeObserver(() => made.resize());
    resized.observe(host.current);
    made.resize();
    setStage(made);
    return () => {
      resized.disconnect();
      made.dispose();
      setStage(undefined);
    };
  }, []);

  useEffect(() => stage?.show(solids ?? []), [stage, solids]);

  const pressed = (e: KeyboardEvent) => {
    const does = !e.ctrlKey && !e.metaKey && !e.altKey && KEYS[e.key];
    if (!does || !stage) return;
    e.preventDefault();
    does(stage);
  };

  return (
    <div className="sw-fill relative min-h-0 flex-1 overflow-hidden">
      <div
        ref={host}
        role="application"
        aria-label={labels?.keys ?? title}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: its keys turn the model
        tabIndex={0}
        onKeyDown={pressed}
        className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      {stage && !problem && (
        <div className="absolute end-2 top-2 flex gap-1 rounded-md border bg-background p-1">
          {BUTTONS.map(({ label, Icon, does }) => (
            <Button
              key={label}
              size="icon-sm"
              variant="ghost"
              title={labels?.[label]}
              aria-label={labels?.[label]}
              onClick={() => does?.(stage)}
            >
              <Icon />
            </Button>
          ))}
        </div>
      )}
      {left && !problem && !failed && (
        <p
          role="status"
          className="absolute inset-x-0 bottom-0 border-t bg-background p-2 text-sm text-muted-foreground"
        >
          {left}
        </p>
      )}
      {(problem || failed) && (
        <p role="status" className="relative p-3 text-sm text-muted-foreground">
          {problem || cant}
        </p>
      )}
    </div>
  );
}
