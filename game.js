/**
 * G0886 - Halcyon Tachometer
 *
 * Level 1: Sheltered Cove – Calibration (90s challenge)
 * Level 2: Receding Moon-Tide – Pressure Finale (100s challenge with progressive eddies)
 *
 * Vanilla JavaScript + HTML5 Canvas only.
 */

(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const WIDTH = canvas.width;   // 1000
  const HEIGHT = canvas.height; // 600

  // =========================================================================
  // Mechanical, Gameplay & Visual Configuration Constants
  // =========================================================================
  const LEVEL1_DURATION = 90;        // 90-second Level 1 calibration challenge
  const LEVEL2_DURATION = 100;       // 100-second Level 2 pressure finale

  const SHAFT_MIN_RPM = 0;
  const SHAFT_MAX_RPM = 1000;
  const SHAFT_STEP_RATE = 275;       // RPM/sec when holding Left/Right Arrow

  const FLYWHEEL_SAFE_MIN = 160;     // Below this = low-output caution (no lose)
  const FLYWHEEL_CAUTION_RPM = 600;  // Amber caution warning threshold
  const FLYWHEEL_DANGER_RPM = 670;   // Red pulsing warning threshold
  const FLYWHEEL_REDLINE_RPM = 720;  // Critical redline -> triggers lose state
  const FLYWHEEL_MAX_RPM = 1000;

  const PRESSURE_MAX = 120;          // PSI dial maximum
  const PRESSURE_CAUTION = 68;       // Amber caution threshold
  const PRESSURE_DANGER = 82;        // Red pulsing warning threshold
  const PRESSURE_REDLINE = 90;       // Critical redline -> triggers lose state

  // Scale angular velocity visually so spokes rotate smoothly without 60Hz aliasing
  const VISUAL_SPIN_SCALE = 0.2;

  const UNIT_LAYOUT = {
    left:  { id: "left",  label: "PORT UNIT",      shortLabel: "PORT (L)",      x: 215, y: 314, w: 266, h: 340 },
    right: { id: "right", label: "STARBOARD UNIT", shortLabel: "STARBOARD (R)", x: 785, y: 314, w: 266, h: 340 }
  };

  const GAUGE_LAYOUT = {
    x: 500,
    y: 278,
    radius: 88
  };

  const MANIFOLD_BOX = {
    x1: 356,
    y1: 245,
    x2: 644,
    y2: 412
  };

  // =========================================================================
  // Custom Game & Simulation State Variables
  // =========================================================================
  const gameState = {
    screen: "intro",          // "intro" | "level2_intro" | "playing" | "won" | "level2_won" | "lost"
    level: 1,                 // 1 or 2
    level1Completed: false,   // Level 2 stays locked until Level 1 is completed

    timeRemaining: LEVEL1_DURATION,
    elapsedTime: 0,
    ambientTime: 0,

    score: 0,
    scoreRate: 0,
    stability: 75,            // 0 to 100%
    stabilityStatus: "STEADY",
    warningLevel: "none",     // "none" | "caution" | "danger"
    warningText: "",
    failureReason: "",

    selectedUnit: "left",     // "left" or "right"
    pressure: 42,             // Central pressure (PSI)
    targetPressure: 42,
    pressureDisturbance: 0,   // Smooth pressure impulse from Level 2 eddies
    flowPulseOffset: 0,

    // Central manifold visual feedback (Level 2 collisions)
    centerVibration: 0,
    centerFlash: 0,

    units: {
      left: {
        shaftRpm: 350,
        flywheelRpm: 350,
        shaftAngle: 0,
        flywheelAngle: 0.4,
        shaftDisturbance: 0,
        shaftSurge: 0,
        vibration: 0,
        flash: 0,
        eddyWarning: false
      },
      right: {
        shaftRpm: 350,
        flywheelRpm: 350,
        shaftAngle: 1.2,
        flywheelAngle: 2.1,
        shaftDisturbance: 0,
        shaftSurge: 0,
        vibration: 0,
        flash: 0,
        eddyWarning: false
      }
    },

    // Level 2 receding moon-tide eddies & splash particles
    eddies: [],
    fifthEddySpawned: false,
    splashParticles: [],
    eddyAlertText: "",
    eddyAlertLevel: "none",   // "none" | "approach" | "impact"
    eddyAlertTimer: 0,
    centerEddyWarning: false,

    keys: {
      ArrowLeft: false,
      ArrowRight: false
    },

    hoveredUnit: null,
    hoveredButtonId: null,
    activeButtons: []
  };

  // =========================================================================
  // Level Initialization & Reset Helpers
  // =========================================================================
  function resetCommonMachinery() {
    gameState.elapsedTime = 0;
    gameState.score = 0;
    gameState.scoreRate = 0;
    gameState.stability = 75;
    gameState.stabilityStatus = "STEADY";
    gameState.warningLevel = "none";
    gameState.warningText = "";
    gameState.failureReason = "";

    gameState.selectedUnit = "left";
    gameState.pressure = 42;
    gameState.targetPressure = 42;
    gameState.pressureDisturbance = 0;
    gameState.centerVibration = 0;
    gameState.centerFlash = 0;
    gameState.centerEddyWarning = false;

    for (const key of ["left", "right"]) {
      const u = gameState.units[key];
      u.shaftRpm = 350;
      u.flywheelRpm = 350;
      u.shaftDisturbance = 0;
      u.shaftSurge = 0;
      u.vibration = 0;
      u.flash = 0;
      u.eddyWarning = false;
    }

    gameState.fifthEddySpawned = false;
    gameState.splashParticles = [];
    gameState.eddyAlertText = "";
    gameState.eddyAlertLevel = "none";
    gameState.eddyAlertTimer = 0;

    gameState.keys.ArrowLeft = false;
    gameState.keys.ArrowRight = false;
    gameState.hoveredButtonId = null;
  }

  function resetLevel1(startImmediately = true) {
    gameState.level = 1;
    gameState.screen = startImmediately ? "playing" : "intro";
    gameState.timeRemaining = LEVEL1_DURATION;
    gameState.eddies = [];
    resetCommonMachinery();
  }

  function createEddy(id, x, y, vx, vy, radius, spinDir, changeInterval) {
    return {
      id,
      x,
      y,
      vx,
      vy,
      targetVx: vx,
      targetVy: vy,
      radius,
      spinAngle: Math.random() * Math.PI * 2,
      spinDir,
      changeTimer: changeInterval * 0.6,
      changeInterval,
      cooldown: 0.6,
      approachingTarget: null,
      trail: []
    };
  }

  function initLevel2Eddies() {
    gameState.eddies = [
      createEddy("eddy_port", 112, 178, 66, 36, 28, 1, 4.4),
      createEddy("eddy_starboard", 888, 186, -68, 34, 29, -1, 5.1),
      createEddy("eddy_center", 130, 468, 72, -48, 25, 1, 3.8),
      createEddy("eddy_cross", 870, 462, -70, -46, 26, -1, 4.8)
    ];
  }

  function openLevel2Intro() {
    if (!gameState.level1Completed) return;
    gameState.level = 2;
    gameState.screen = "level2_intro";
    gameState.timeRemaining = LEVEL2_DURATION;
    resetCommonMachinery();
    initLevel2Eddies();
  }

  function startLevel2() {
    if (!gameState.level1Completed) return;
    gameState.level = 2;
    gameState.screen = "playing";
    gameState.timeRemaining = LEVEL2_DURATION;
    resetCommonMachinery();
    initLevel2Eddies();
  }

  // =========================================================================
  // Input Handling (Keyboard & Mouse — Registered Once)
  // =========================================================================
  function getCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left) * (WIDTH / rect.width),
      y: (clientY - rect.top) * (HEIGHT / rect.height)
    };
  }

  function hitTestUnit(x, y) {
    for (const key of ["left", "right"]) {
      const box = UNIT_LAYOUT[key];
      if (
        x >= box.x - box.w / 2 &&
        x <= box.x + box.w / 2 &&
        y >= box.y - box.h / 2 &&
        y <= box.y + box.h / 2
      ) {
        return key;
      }
    }
    return null;
  }

  function hitTestButton(x, y) {
    for (const btn of gameState.activeButtons) {
      if (x >= btn.x && x <= btn.x + btn.w && y >= btn.y && y <= btn.y + btn.h) {
        return btn;
      }
    }
    return null;
  }

  window.addEventListener("keydown", (e) => {
    const keyLower = e.key.toLowerCase();

    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      if (gameState.screen === "playing") {
        gameState.keys[e.key] = true;
      }
    } else if (gameState.screen === "playing" && keyLower === "a") {
      gameState.selectedUnit = "left";
    } else if (gameState.screen === "playing" && keyLower === "d") {
      gameState.selectedUnit = "right";
    } else if (e.key === "Enter" && !e.repeat) {
      if (gameState.screen === "intro") {
        resetLevel1(true);
      } else if (gameState.screen === "level2_intro") {
        startLevel2();
      } else if (gameState.screen === "lost") {
        if (gameState.level === 2) startLevel2();
        else resetLevel1(true);
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      gameState.keys[e.key] = false;
    }
  });

  window.addEventListener("blur", () => {
    gameState.keys.ArrowLeft = false;
    gameState.keys.ArrowRight = false;
  });

  canvas.addEventListener("mousedown", (e) => {
    const pos = getCanvasCoords(e.clientX, e.clientY);

    if (gameState.screen !== "playing") {
      const btn = hitTestButton(pos.x, pos.y);
      if (btn && btn.onClick && !btn.disabled) {
        btn.onClick();
      }
      return;
    }

    const hit = hitTestUnit(pos.x, pos.y);
    if (hit) {
      gameState.selectedUnit = hit;
    }
  });

  canvas.addEventListener("mousemove", (e) => {
    const pos = getCanvasCoords(e.clientX, e.clientY);

    if (gameState.screen !== "playing") {
      const btn = hitTestButton(pos.x, pos.y);
      gameState.hoveredButtonId = btn && !btn.disabled ? btn.id : null;
      gameState.hoveredUnit = null;
      canvas.style.cursor = btn && !btn.disabled ? "pointer" : "default";
      return;
    }

    gameState.hoveredButtonId = null;
    const hit = hitTestUnit(pos.x, pos.y);
    gameState.hoveredUnit = hit;
    canvas.style.cursor = hit ? "pointer" : "default";
  });

  canvas.addEventListener("mouseleave", () => {
    gameState.hoveredUnit = null;
    gameState.hoveredButtonId = null;
    canvas.style.cursor = "default";
  });

  // =========================================================================
  // Core Mechanical Physics & Level 2 Progressive Eddy Interactions
  // =========================================================================
  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function distanceToRect(px, py, x1, y1, x2, y2) {
    const cx = clamp(px, x1, x2);
    const cy = clamp(py, y1, y2);
    const dx = px - cx;
    const dy = py - cy;
    return { dist: Math.hypot(dx, dy), nx: dx, ny: dy, closestX: cx, closestY: cy };
  }

  function spawnSplash(x, y, count = 20) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const speed = 55 + Math.random() * 145;
      gameState.splashParticles.push({
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 45,
        size: 2 + Math.random() * 3.5,
        life: 0.45 + Math.random() * 0.45,
        maxLife: 0.9
      });
    }
  }

  function updateLevel2Eddies(dt) {
    const leftUnit = gameState.units.left;
    const rightUnit = gameState.units.right;

    leftUnit.eddyWarning = false;
    rightUnit.eddyWarning = false;
    gameState.centerEddyWarning = false;

    if (gameState.eddyAlertTimer > 0) {
      gameState.eddyAlertTimer = Math.max(0, gameState.eddyAlertTimer - dt);
      if (gameState.eddyAlertTimer === 0) {
        gameState.eddyAlertLevel = "none";
        gameState.eddyAlertText = "";
      }
    }

    // Progressive escalation over the 100-second Level 2 duration (0.0 -> 1.0)
    const progress = clamp(gameState.elapsedTime / LEVEL2_DURATION, 0, 1);
    const speedMultiplier = 1 + 0.45 * progress;
    const disturbanceScale = 1 + 0.4 * progress;
    const cooldownDuration = 3.6 - 0.9 * progress;

    // Activate a 5th moon-tide eddy at 45 seconds for heightened finale tension
    if (!gameState.fifthEddySpawned && gameState.elapsedTime >= 45) {
      gameState.fifthEddySpawned = true;
      gameState.eddies.push(createEddy("eddy_surge", 92, 470, 88, -68, 27, 1, 3.6));
      gameState.eddyAlertLevel = "approach";
      gameState.eddyAlertText = "5TH MOON-TIDE EDDY ENTERING COVE!";
      gameState.eddyAlertTimer = 2.2;
    }

    const targets = [
      {
        key: "left",
        label: "PORT RIG (LEFT)",
        cx: UNIT_LAYOUT.left.x,
        cy: UNIT_LAYOUT.left.y,
        x1: UNIT_LAYOUT.left.x - UNIT_LAYOUT.left.w / 2,
        y1: UNIT_LAYOUT.left.y - UNIT_LAYOUT.left.h / 2,
        x2: UNIT_LAYOUT.left.x + UNIT_LAYOUT.left.w / 2,
        y2: UNIT_LAYOUT.left.y + UNIT_LAYOUT.left.h / 2
      },
      {
        key: "right",
        label: "STARBOARD RIG (RIGHT)",
        cx: UNIT_LAYOUT.right.x,
        cy: UNIT_LAYOUT.right.y,
        x1: UNIT_LAYOUT.right.x - UNIT_LAYOUT.right.w / 2,
        y1: UNIT_LAYOUT.right.y - UNIT_LAYOUT.right.h / 2,
        x2: UNIT_LAYOUT.right.x + UNIT_LAYOUT.right.w / 2,
        y2: UNIT_LAYOUT.right.y + UNIT_LAYOUT.right.h / 2
      },
      {
        key: "center",
        label: "CENTRAL MANIFOLD",
        cx: 500,
        cy: 314,
        x1: MANIFOLD_BOX.x1,
        y1: MANIFOLD_BOX.y1,
        x2: MANIFOLD_BOX.x2,
        y2: MANIFOLD_BOX.y2
      }
    ];

    let closestApproachLabel = "";
    let closestApproachDist = Infinity;

    for (const eddy of gameState.eddies) {
      eddy.spinAngle = (eddy.spinAngle + eddy.spinDir * (4.2 + 2.2 * progress) * dt) % (Math.PI * 2);
      eddy.cooldown = Math.max(0, eddy.cooldown - dt);

      // Direction-change interval tightens gradually as tide recedes
      eddy.changeTimer -= dt;
      if (eddy.changeTimer <= 0) {
        eddy.changeTimer = eddy.changeInterval * (1 - 0.32 * progress);
        const speed = (68 + Math.random() * 44) * speedMultiplier;
        const aimX = 170 + Math.random() * 660;
        const aimY = 175 + Math.random() * 300;
        const ang = Math.atan2(aimY - eddy.y, aimX - eddy.x) + (Math.random() - 0.5) * 0.65;
        eddy.targetVx = Math.cos(ang) * speed;
        eddy.targetVy = Math.sin(ang) * speed;
      }

      eddy.vx += (eddy.targetVx - eddy.vx) * Math.min(1, 2.4 * dt);
      eddy.vy += (eddy.targetVy - eddy.vy) * Math.min(1, 2.4 * dt);

      eddy.x += eddy.vx * dt;
      eddy.y += eddy.vy * dt;

      const minX = 68;
      const maxX = WIDTH - 68;
      const minY = 148;
      const maxY = 518;

      if (eddy.x < minX) {
        eddy.x = minX;
        eddy.vx = Math.abs(eddy.vx);
        eddy.targetVx = Math.abs(eddy.targetVx);
      } else if (eddy.x > maxX) {
        eddy.x = maxX;
        eddy.vx = -Math.abs(eddy.vx);
        eddy.targetVx = -Math.abs(eddy.targetVx);
      }

      if (eddy.y < minY) {
        eddy.y = minY;
        eddy.vy = Math.abs(eddy.vy);
        eddy.targetVy = Math.abs(eddy.targetVy);
      } else if (eddy.y > maxY) {
        eddy.y = maxY;
        eddy.vy = -Math.abs(eddy.vy);
        eddy.targetVy = -Math.abs(eddy.targetVy);
      }

      eddy.trail.push({ x: eddy.x, y: eddy.y });
      if (eddy.trail.length > 14) {
        eddy.trail.shift();
      }

      eddy.approachingTarget = null;

      for (const target of targets) {
        const hit = distanceToRect(eddy.x, eddy.y, target.x1, target.y1, target.x2, target.y2);

        if (hit.dist <= eddy.radius * 0.72 && eddy.cooldown <= 0) {
          eddy.cooldown = cooldownDuration;

          const bounceAng = Math.atan2(eddy.y - target.cy, eddy.x - target.cx);
          const speed = Math.max(80 * speedMultiplier, Math.hypot(eddy.vx, eddy.vy));
          eddy.vx = Math.cos(bounceAng) * speed;
          eddy.vy = Math.sin(bounceAng) * speed;
          eddy.targetVx = eddy.vx;
          eddy.targetVy = eddy.vy;

          spawnSplash(hit.closestX, hit.closestY, 24);

          if (target.key === "left") {
            leftUnit.shaftDisturbance += 26 * disturbanceScale;
            leftUnit.shaftSurge = clamp(leftUnit.shaftSurge + 65 * disturbanceScale, 0, 95);
            leftUnit.vibration = 1.0;
            leftUnit.flash = 1.0;
            gameState.pressureDisturbance = clamp(
              gameState.pressureDisturbance + 6 * disturbanceScale,
              0,
              18
            );
          } else if (target.key === "right") {
            rightUnit.shaftDisturbance += 26 * disturbanceScale;
            rightUnit.shaftSurge = clamp(rightUnit.shaftSurge + 65 * disturbanceScale, 0, 95);
            rightUnit.vibration = 1.0;
            rightUnit.flash = 1.0;
            gameState.pressureDisturbance = clamp(
              gameState.pressureDisturbance + 6 * disturbanceScale,
              0,
              18
            );
          } else {
            gameState.pressureDisturbance = clamp(
              gameState.pressureDisturbance + 9 * disturbanceScale,
              0,
              20
            );
            leftUnit.shaftDisturbance += 14 * disturbanceScale;
            rightUnit.shaftDisturbance += 14 * disturbanceScale;
            leftUnit.shaftSurge = clamp(leftUnit.shaftSurge + 38 * disturbanceScale, 0, 95);
            rightUnit.shaftSurge = clamp(rightUnit.shaftSurge + 38 * disturbanceScale, 0, 95);
            gameState.centerVibration = 1.0;
            gameState.centerFlash = 1.0;
          }

          gameState.eddyAlertLevel = "impact";
          gameState.eddyAlertText = `EDDY IMPACT ON ${target.label}! PRESSURE & SHAFTS DISTURBED`;
          gameState.eddyAlertTimer = 1.8;
          break;
        }

        if (hit.dist < 140) {
          const toTargetX = target.cx - eddy.x;
          const toTargetY = target.cy - eddy.y;
          const dot = toTargetX * eddy.vx + toTargetY * eddy.vy;
          if (dot > 0) {
            eddy.approachingTarget = target.key;
            if (target.key === "left") leftUnit.eddyWarning = true;
            else if (target.key === "right") rightUnit.eddyWarning = true;
            else gameState.centerEddyWarning = true;

            if (hit.dist < closestApproachDist) {
              closestApproachDist = hit.dist;
              closestApproachLabel = target.label;
            }
          }
        }
      }
    }

    if (gameState.eddyAlertLevel !== "impact") {
      if (closestApproachLabel) {
        gameState.eddyAlertLevel = "approach";
        gameState.eddyAlertText = `MOON-TIDE EDDY APPROACHING ${closestApproachLabel}`;
      } else if (gameState.eddyAlertTimer === 0) {
        gameState.eddyAlertLevel = "none";
        gameState.eddyAlertText = "";
      }
    }

    for (let i = gameState.splashParticles.length - 1; i >= 0; i--) {
      const p = gameState.splashParticles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 240 * dt;
      p.life -= dt;
      if (p.life <= 0) {
        gameState.splashParticles.splice(i, 1);
      }
    }
  }

  function updateSimulation(dt) {
    gameState.ambientTime += dt;

    const left = gameState.units.left;
    const right = gameState.units.right;

    // On non-playing screens, keep background water & machinery gently idling
    if (gameState.screen !== "playing") {
      for (const unit of [left, right]) {
        const shaftRad = (unit.shaftRpm / 60) * Math.PI * 2 * VISUAL_SPIN_SCALE;
        const wheelRad = (unit.flywheelRpm / 60) * Math.PI * 2 * VISUAL_SPIN_SCALE;
        unit.shaftAngle = (unit.shaftAngle + shaftRad * dt) % (Math.PI * 2);
        unit.flywheelAngle = (unit.flywheelAngle + wheelRad * dt) % (Math.PI * 2);
      }
      gameState.flowPulseOffset = (gameState.flowPulseOffset + 32 * dt) % 28;
      return;
    }

    gameState.elapsedTime += dt;
    gameState.timeRemaining = Math.max(0, gameState.timeRemaining - dt);

    // 1. Player shaft speed controls (always responsive even during eddy impacts)
    const activeUnit = gameState.units[gameState.selectedUnit];
    if (gameState.keys.ArrowRight && !gameState.keys.ArrowLeft) {
      activeUnit.shaftRpm = clamp(
        activeUnit.shaftRpm + SHAFT_STEP_RATE * dt,
        SHAFT_MIN_RPM,
        SHAFT_MAX_RPM
      );
    } else if (gameState.keys.ArrowLeft && !gameState.keys.ArrowRight) {
      activeUnit.shaftRpm = clamp(
        activeUnit.shaftRpm - SHAFT_STEP_RATE * dt,
        SHAFT_MIN_RPM,
        SHAFT_MAX_RPM
      );
    }

    // 2. Tidal / governor drift (Level 1 unchanged; Level 2 scales progressively)
    if (gameState.level === 1) {
      if (gameState.elapsedTime > 3) {
        const t = gameState.elapsedTime - 3;
        const leftDrift = (10 + 18 * Math.sin(t * 0.42)) * dt;
        const rightDrift = (10 + 18 * Math.cos(t * 0.35 + 0.8)) * dt;
        left.shaftRpm = clamp(left.shaftRpm + leftDrift, SHAFT_MIN_RPM, SHAFT_MAX_RPM);
        right.shaftRpm = clamp(right.shaftRpm + rightDrift, SHAFT_MIN_RPM, SHAFT_MAX_RPM);
      }
    } else {
      const progress = clamp(gameState.elapsedTime / LEVEL2_DURATION, 0, 1);
      const t = gameState.elapsedTime;
      const driftScale = 1 + 0.35 * progress;
      const leftDrift = (28 * Math.sin(t * 0.56)) * driftScale * dt;
      const rightDrift = (28 * Math.cos(t * 0.49 + 1.1)) * driftScale * dt;
      left.shaftRpm = clamp(left.shaftRpm + leftDrift, SHAFT_MIN_RPM, SHAFT_MAX_RPM);
      right.shaftRpm = clamp(right.shaftRpm + rightDrift, SHAFT_MIN_RPM, SHAFT_MAX_RPM);

      updateLevel2Eddies(dt);

      for (const u of [left, right]) {
        if (Math.abs(u.shaftDisturbance) > 0.1) {
          const transfer = u.shaftDisturbance * Math.min(1, 3.2 * dt);
          u.shaftRpm = clamp(u.shaftRpm + transfer, SHAFT_MIN_RPM, SHAFT_MAX_RPM);
          u.shaftDisturbance -= transfer;
        }
        if (u.shaftSurge > 0.1) {
          u.shaftSurge = Math.max(0, u.shaftSurge - 65 * dt);
        }
        u.vibration = Math.max(0, u.vibration - 2.3 * dt);
        u.flash = Math.max(0, u.flash - 2.0 * dt);
      }

      gameState.centerVibration = Math.max(0, gameState.centerVibration - 2.3 * dt);
      gameState.centerFlash = Math.max(0, gameState.centerFlash - 2.0 * dt);
    }

    // 3. Coupled Flywheel Mechanics (includes temporary eddy shaft surge)
    const leftEffectiveShaft = clamp(left.shaftRpm + left.shaftSurge, SHAFT_MIN_RPM, SHAFT_MAX_RPM);
    const rightEffectiveShaft = clamp(right.shaftRpm + right.shaftSurge, SHAFT_MIN_RPM, SHAFT_MAX_RPM);

    const leftTargetFlywheel = leftEffectiveShaft * 0.86 + rightEffectiveShaft * 0.14;
    const rightTargetFlywheel = rightEffectiveShaft * 0.86 + leftEffectiveShaft * 0.14;

    const spinUpRate = 2.4;
    const coastDownRate = 1.25;

    left.flywheelRpm +=
      (leftTargetFlywheel - left.flywheelRpm) *
      Math.min(1, (leftTargetFlywheel >= left.flywheelRpm ? spinUpRate : coastDownRate) * dt);

    right.flywheelRpm +=
      (rightTargetFlywheel - right.flywheelRpm) *
      Math.min(1, (rightTargetFlywheel >= right.flywheelRpm ? spinUpRate : coastDownRate) * dt);

    // 4. Central Pressure Mechanics
    const combinedFlywheelAvg = (left.flywheelRpm + right.flywheelRpm) * 0.5;
    const basePressureTarget = (combinedFlywheelAvg / FLYWHEEL_MAX_RPM) * PRESSURE_MAX;

    if (gameState.level === 2 && gameState.pressureDisturbance > 0.05) {
      gameState.pressureDisturbance = Math.max(0, gameState.pressureDisturbance - 7.5 * dt);
    }

    gameState.targetPressure = clamp(
      basePressureTarget + gameState.pressureDisturbance,
      0,
      PRESSURE_MAX
    );

    const pressureRate = gameState.targetPressure >= gameState.pressure ? 1.85 : 1.1;
    gameState.pressure += (gameState.targetPressure - gameState.pressure) * Math.min(1, pressureRate * dt);

    // 5. Visual Warning Levels (Caution & Danger)
    const maxWheel = Math.max(left.flywheelRpm, right.flywheelRpm);
    const maxShaft = Math.max(left.shaftRpm, right.shaftRpm);

    if (
      gameState.pressure >= PRESSURE_DANGER ||
      maxWheel >= FLYWHEEL_DANGER_RPM ||
      maxShaft >= FLYWHEEL_REDLINE_RPM
    ) {
      gameState.warningLevel = "danger";
      if (gameState.pressure >= PRESSURE_DANGER) {
        gameState.warningText = "DANGER: CENTRAL PRESSURE APPROACHING REDLINE!";
      } else if (left.flywheelRpm >= FLYWHEEL_DANGER_RPM) {
        gameState.warningText = "DANGER: PORT FLYWHEEL APPROACHING REDLINE!";
      } else if (right.flywheelRpm >= FLYWHEEL_DANGER_RPM) {
        gameState.warningText = "DANGER: STARBOARD FLYWHEEL APPROACHING REDLINE!";
      } else {
        gameState.warningText = "DANGER: SHAFT OVERSPEED — REDUCE RPM!";
      }
    } else if (
      gameState.pressure >= PRESSURE_CAUTION ||
      maxWheel >= FLYWHEEL_CAUTION_RPM ||
      maxShaft >= FLYWHEEL_CAUTION_RPM
    ) {
      gameState.warningLevel = "caution";
      gameState.warningText = "CAUTION: ELEVATED SPEED / PRESSURE — TRIM SHAFTS";
    } else {
      gameState.warningLevel = "none";
      gameState.warningText = "";
    }

    // 6. Stability Meter & Score Calculation
    const bothAboveMin = left.flywheelRpm >= FLYWHEEL_SAFE_MIN && right.flywheelRpm >= FLYWHEEL_SAFE_MIN;
    const isOptimalSafe =
      bothAboveMin &&
      maxWheel < FLYWHEEL_CAUTION_RPM &&
      gameState.pressure < PRESSURE_CAUTION;

    const levelScoreScale = gameState.level === 2 ? 1.3 : 1.0;

    if (isOptimalSafe) {
      const balanceDiff = Math.abs(left.flywheelRpm - right.flywheelRpm);
      const balanceBonus = balanceDiff < 90 ? 1.25 : 1.0;
      gameState.stability = clamp(gameState.stability + 6.5 * balanceBonus * dt, 0, 100);

      const stabilityMultiplier = 1 + (gameState.stability / 100) * 0.8;
      gameState.scoreRate = 25 * stabilityMultiplier * levelScoreScale;
      gameState.score = Math.max(0, gameState.score + gameState.scoreRate * dt);
      gameState.stabilityStatus = gameState.stability >= 85 ? "OPTIMAL" : "STABLE";
    } else if (gameState.warningLevel === "danger") {
      gameState.stability = clamp(gameState.stability - 16 * dt, 0, 100);
      gameState.scoreRate = -35 * levelScoreScale;
      gameState.score = Math.max(0, gameState.score + gameState.scoreRate * dt);
      gameState.stabilityStatus = "CRITICAL";
    } else if (gameState.warningLevel === "caution") {
      gameState.stability = clamp(gameState.stability - 6.5 * dt, 0, 100);
      gameState.scoreRate = -12 * levelScoreScale;
      gameState.score = Math.max(0, gameState.score + gameState.scoreRate * dt);
      gameState.stabilityStatus = "UNSTABLE";
    } else {
      gameState.stability = clamp(gameState.stability - 4 * dt, 0, 100);
      gameState.scoreRate = 4 * levelScoreScale;
      gameState.score = Math.max(0, gameState.score + gameState.scoreRate * dt);
      gameState.stabilityStatus = "LOW OUTPUT";
    }

    // 7. Advance shaft & flywheel rotation angles smoothly
    for (const unit of [left, right]) {
      const shaftRadPerSec = (unit.shaftRpm / 60) * Math.PI * 2 * VISUAL_SPIN_SCALE;
      const flywheelRadPerSec = (unit.flywheelRpm / 60) * Math.PI * 2 * VISUAL_SPIN_SCALE;
      unit.shaftAngle = (unit.shaftAngle + shaftRadPerSec * dt) % (Math.PI * 2);
      unit.flywheelAngle = (unit.flywheelAngle + flywheelRadPerSec * dt) % (Math.PI * 2);
    }

    const flowSpeed = 18 + (gameState.pressure / PRESSURE_MAX) * 95;
    gameState.flowPulseOffset = (gameState.flowPulseOffset + flowSpeed * dt) % 28;

    // 8. Win / Lose Evaluation (Both Level 1 and Level 2)
    if (left.flywheelRpm >= FLYWHEEL_REDLINE_RPM) {
      gameState.screen = "lost";
      gameState.failureReason = `Port Flywheel reached redline (${Math.round(left.flywheelRpm)} / ${FLYWHEEL_REDLINE_RPM} RPM).`;
      return;
    }
    if (right.flywheelRpm >= FLYWHEEL_REDLINE_RPM) {
      gameState.screen = "lost";
      gameState.failureReason = `Starboard Flywheel reached redline (${Math.round(right.flywheelRpm)} / ${FLYWHEEL_REDLINE_RPM} RPM).`;
      return;
    }
    if (gameState.pressure >= PRESSURE_REDLINE) {
      gameState.screen = "lost";
      gameState.failureReason = `Central Pressure reached critical redline (${gameState.pressure.toFixed(0)} / ${PRESSURE_REDLINE} PSI).`;
      return;
    }

    if (gameState.timeRemaining <= 0) {
      if (gameState.level === 1) {
        gameState.screen = "won";
        gameState.level1Completed = true;
        gameState.score += Math.round(gameState.stability * 5);
      } else {
        gameState.screen = "level2_won";
        gameState.score += Math.round(gameState.stability * 8);
      }
    }
  }

  // =========================================================================
  // Scene Rendering: Sheltered Tidepool Background (Level 1 vs Level 2)
  // =========================================================================
  function drawTidepoolBackground(t) {
    const isL2 = gameState.level === 2;

    const bgGrad = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    if (isL2) {
      bgGrad.addColorStop(0, "#020a14");
      bgGrad.addColorStop(0.28, "#051726");
      bgGrad.addColorStop(0.58, "#062133");
      bgGrad.addColorStop(1, "#010912");
    } else {
      bgGrad.addColorStop(0, "#051523");
      bgGrad.addColorStop(0.28, "#082538");
      bgGrad.addColorStop(0.55, "#0b3549");
      bgGrad.addColorStop(1, "#041621");
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const coveGlow = ctx.createRadialGradient(500, 40, 20, 500, 120, 460);
    if (isL2) {
      coveGlow.addColorStop(0, "rgba(155, 218, 245, 0.12)");
      coveGlow.addColorStop(0.55, "rgba(25, 86, 118, 0.08)");
      coveGlow.addColorStop(1, "rgba(2, 10, 20, 0)");
    } else {
      coveGlow.addColorStop(0, "rgba(127, 212, 203, 0.14)");
      coveGlow.addColorStop(0.55, "rgba(44, 134, 148, 0.08)");
      coveGlow.addColorStop(1, "rgba(6, 21, 36, 0)");
    }
    ctx.fillStyle = coveGlow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Distant sheltered cove rock walls
    ctx.fillStyle = isL2 ? "#04111c" : "#071b29";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(240, 0);
    ctx.quadraticCurveTo(175, 55, 118, 92);
    ctx.quadraticCurveTo(60, 126, 0, 152);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(WIDTH, 0);
    ctx.lineTo(WIDTH - 245, 0);
    ctx.quadraticCurveTo(WIDTH - 170, 52, WIDTH - 110, 95);
    ctx.quadraticCurveTo(WIDTH - 52, 128, WIDTH, 155);
    ctx.closePath();
    ctx.fill();

    // Tidepool water basin
    const tideShift = isL2 ? Math.sin(t * 0.65) * 14 : 0;
    const waterTop = (isL2 ? 386 : 408) + tideShift;
    const waveAmp1 = isL2 ? 6.5 : 2.5;
    const waveAmp2 = isL2 ? 3.8 : 1.5;
    const waveSpeed = isL2 ? 2.4 : 1.1;

    const waterGrad = ctx.createLinearGradient(0, waterTop, 0, HEIGHT);
    if (isL2) {
      waterGrad.addColorStop(0, "rgba(10, 52, 76, 0.78)");
      waterGrad.addColorStop(0.35, "rgba(5, 31, 49, 0.92)");
      waterGrad.addColorStop(1, "rgba(2, 11, 20, 0.98)");
    } else {
      waterGrad.addColorStop(0, "rgba(19, 88, 108, 0.65)");
      waterGrad.addColorStop(0.35, "rgba(11, 56, 74, 0.85)");
      waterGrad.addColorStop(1, "rgba(4, 22, 34, 0.96)");
    }
    ctx.fillStyle = waterGrad;

    ctx.beginPath();
    ctx.moveTo(0, HEIGHT);
    ctx.lineTo(0, waterTop);
    for (let x = 0; x <= WIDTH; x += 20) {
      const waveY =
        waterTop +
        Math.sin(x * 0.02 + t * waveSpeed) * waveAmp1 +
        Math.cos(x * 0.011 - t * waveSpeed * 0.7) * waveAmp2;
      ctx.lineTo(x, waveY);
    }
    ctx.lineTo(WIDTH, HEIGHT);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = isL2 ? "rgba(136, 224, 245, 0.42)" : "rgba(148, 226, 220, 0.32)";
    ctx.lineWidth = isL2 ? 2.5 : 2;
    ctx.beginPath();
    for (let x = 0; x <= WIDTH; x += 18) {
      const waveY =
        waterTop +
        Math.sin(x * 0.02 + t * waveSpeed) * waveAmp1 +
        Math.cos(x * 0.011 - t * waveSpeed * 0.7) * waveAmp2;
      if (x === 0) ctx.moveTo(x, waveY);
      else ctx.lineTo(x, waveY);
    }
    ctx.stroke();

    ctx.save();
    const bandCount = isL2 ? 6 : 4;
    for (let i = 0; i < bandCount; i++) {
      const bandY = waterTop + 34 + i * 26;
      const drift = Math.sin(t * (isL2 ? 1.4 : 0.55) + i * 1.3) * (isL2 ? 48 : 24);
      ctx.strokeStyle = isL2
        ? `rgba(116, 212, 238, ${0.13 - i * 0.015})`
        : `rgba(127, 212, 203, ${0.09 - i * 0.014})`;
      ctx.lineWidth = isL2 ? 2 : 1.5;
      ctx.beginPath();
      for (let x = 40; x <= WIDTH - 40; x += 36) {
        const y = bandY + Math.sin((x + drift) * 0.022 + i) * (isL2 ? 4.2 : 2);
        if (x === 40) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();

    drawTidepoolRocks();
    drawSupportGantry();
  }

  function drawTidepoolRocks() {
    ctx.fillStyle = gameState.level === 2 ? "#040f19" : "#081b28";
    ctx.beginPath();
    ctx.moveTo(0, HEIGHT);
    ctx.lineTo(0, 488);
    ctx.quadraticCurveTo(55, 476, 95, 504);
    ctx.quadraticCurveTo(145, 532, 205, 560);
    ctx.lineTo(240, HEIGHT);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(WIDTH, HEIGHT);
    ctx.lineTo(WIDTH, 490);
    ctx.quadraticCurveTo(WIDTH - 60, 476, WIDTH - 102, 506);
    ctx.quadraticCurveTo(WIDTH - 150, 534, WIDTH - 208, 562);
    ctx.lineTo(WIDTH - 242, HEIGHT);
    ctx.closePath();
    ctx.fill();
  }

  function drawSupportGantry() {
    const pilings = [115, 315, 500, 685, 885];
    for (const px of pilings) {
      const colGrad = ctx.createLinearGradient(px - 8, 0, px + 8, 0);
      colGrad.addColorStop(0, "#10283a");
      colGrad.addColorStop(0.5, "#23465d");
      colGrad.addColorStop(1, "#0b1c29");
      ctx.fillStyle = colGrad;
      ctx.fillRect(px - 7, 482, 14, 118);
    }

    const deckGrad = ctx.createLinearGradient(0, 482, 0, 504);
    deckGrad.addColorStop(0, "#29465c");
    deckGrad.addColorStop(0.5, "#172d3f");
    deckGrad.addColorStop(1, "#0c1b28");
    ctx.fillStyle = deckGrad;
    ctx.fillRect(58, 482, WIDTH - 116, 20);

    ctx.strokeStyle = "rgba(197, 159, 89, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(58, 482, WIDTH - 116, 20);

    ctx.fillStyle = "rgba(218, 181, 112, 0.55)";
    for (let rx = 74; rx <= WIDTH - 74; rx += 32) {
      ctx.beginPath();
      ctx.arc(rx, 492, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // =========================================================================
  // Level 2 Rendering: Moving Moon-Tide Eddies, Warning Lights & Splashes
  // =========================================================================
  function drawLevel2Eddies() {
    if (gameState.level !== 2) return;

    for (const eddy of gameState.eddies) {
      ctx.save();

      if (eddy.trail.length > 1) {
        for (let i = 1; i < eddy.trail.length; i++) {
          const alpha = (i / eddy.trail.length) * 0.22;
          ctx.strokeStyle = `rgba(118, 224, 245, ${alpha})`;
          ctx.lineWidth = (i / eddy.trail.length) * 8;
          ctx.beginPath();
          ctx.moveTo(eddy.trail[i - 1].x, eddy.trail[i - 1].y);
          ctx.lineTo(eddy.trail[i].x, eddy.trail[i].y);
          ctx.stroke();
        }
      }

      const lookAheadSec = 1.15;
      const predX = clamp(eddy.x + eddy.vx * lookAheadSec, 55, WIDTH - 55);
      const predY = clamp(eddy.y + eddy.vy * lookAheadSec, 145, 525);
      const isApproaching = eddy.approachingTarget !== null;

      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = isApproaching
        ? "rgba(240, 180, 76, 0.72)"
        : "rgba(130, 228, 248, 0.45)";
      ctx.lineWidth = isApproaching ? 2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(eddy.x, eddy.y);
      ctx.lineTo(predX, predY);
      ctx.stroke();
      ctx.restore();

      const ang = Math.atan2(predY - eddy.y, predX - eddy.x);
      ctx.fillStyle = isApproaching ? "#f0b44c" : "rgba(130, 228, 248, 0.75)";
      ctx.beginPath();
      ctx.moveTo(predX, predY);
      ctx.lineTo(predX - Math.cos(ang - 0.45) * 9, predY - Math.sin(ang - 0.45) * 9);
      ctx.lineTo(predX - Math.cos(ang + 0.45) * 9, predY - Math.sin(ang + 0.45) * 9);
      ctx.closePath();
      ctx.fill();

      ctx.translate(eddy.x, eddy.y);

      const outerGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, eddy.radius + 10);
      outerGlow.addColorStop(0, "rgba(10, 45, 72, 0.85)");
      outerGlow.addColorStop(0.55, isApproaching ? "rgba(240, 180, 76, 0.35)" : "rgba(72, 198, 228, 0.32)");
      outerGlow.addColorStop(1, "rgba(72, 198, 228, 0)");
      ctx.fillStyle = outerGlow;
      ctx.beginPath();
      ctx.arc(0, 0, eddy.radius + 10, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(eddy.spinAngle);
      for (let arm = 0; arm < 3; arm++) {
        ctx.save();
        ctx.rotate((arm * Math.PI * 2) / 3);
        ctx.strokeStyle = isApproaching
          ? "rgba(255, 214, 128, 0.85)"
          : "rgba(154, 238, 255, 0.78)";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let r = 4; r <= eddy.radius; r += 3) {
          const theta = (r / eddy.radius) * Math.PI * 1.45 * eddy.spinDir;
          const sx = Math.cos(theta) * r;
          const sy = Math.sin(theta) * r;
          if (r === 4) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        ctx.restore();
      }

      ctx.strokeStyle = isApproaching ? "rgba(240, 180, 76, 0.75)" : "rgba(140, 232, 247, 0.55)";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, eddy.radius - 2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = "#031320";
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  function drawSplashParticles() {
    if (gameState.level !== 2 || gameState.splashParticles.length === 0) return;

    ctx.save();
    for (const p of gameState.splashParticles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = `rgba(170, 242, 255, ${alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBeaconLight(x, y, state) {
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = "#8a6b35";
    ctx.fillRect(-10, 0, 20, 6);

    const pulse = 0.55 + 0.45 * Math.sin(gameState.ambientTime * (state === "alert" ? 14 : 6));
    let domeColor = "#3c5e70";
    let glowColor = null;

    if (state === "alert") {
      domeColor = "#ff5e57";
      glowColor = `rgba(255, 94, 87, ${0.42 * pulse})`;
    } else if (state === "warn") {
      domeColor = "#f0b44c";
      glowColor = `rgba(240, 180, 76, ${0.32 * pulse})`;
    }

    if (glowColor) {
      const glow = ctx.createRadialGradient(0, -6, 2, 0, -6, 28);
      glow.addColorStop(0, glowColor);
      glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, -6, 28, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = domeColor;
    ctx.beginPath();
    ctx.arc(0, 0, 7.5, Math.PI, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "#e8cf97";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }

  function drawMechanicalWarningLights() {
    if (gameState.level !== 2) return;

    const left = gameState.units.left;
    const right = gameState.units.right;

    const leftState =
      left.flash > 0.1 || left.flywheelRpm >= FLYWHEEL_DANGER_RPM
        ? "alert"
        : left.eddyWarning || left.flywheelRpm >= FLYWHEEL_CAUTION_RPM
        ? "warn"
        : "idle";

    const rightState =
      right.flash > 0.1 || right.flywheelRpm >= FLYWHEEL_DANGER_RPM
        ? "alert"
        : right.eddyWarning || right.flywheelRpm >= FLYWHEEL_CAUTION_RPM
        ? "warn"
        : "idle";

    const centerState =
      gameState.centerFlash > 0.1 || gameState.pressure >= PRESSURE_DANGER
        ? "alert"
        : gameState.centerEddyWarning || gameState.pressure >= PRESSURE_CAUTION
        ? "warn"
        : "idle";

    drawBeaconLight(UNIT_LAYOUT.left.x - 95, UNIT_LAYOUT.left.y - UNIT_LAYOUT.left.h / 2 - 6, leftState);
    drawBeaconLight(UNIT_LAYOUT.right.x + 95, UNIT_LAYOUT.right.y - UNIT_LAYOUT.right.h / 2 - 6, rightState);
    drawBeaconLight(GAUGE_LAYOUT.x, GAUGE_LAYOUT.y - GAUGE_LAYOUT.radius - 15, centerState);
  }

  function drawDangerEdgePulse() {
    if (gameState.screen !== "playing" || gameState.warningLevel !== "danger") return;
    const pulse = 0.12 + 0.12 * Math.sin(gameState.ambientTime * 11);
    ctx.save();
    ctx.strokeStyle = `rgba(239, 83, 80, ${pulse + 0.2})`;
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, WIDTH - 12, HEIGHT - 12);
    ctx.restore();
  }

  // =========================================================================
  // Scene Rendering: Central Pressure Pipes & Gauge
  // =========================================================================
  function getPressureColor(pressure) {
    if (pressure >= PRESSURE_DANGER) return "#ef5350";
    if (pressure >= PRESSURE_CAUTION) return "#f0b44c";
    return "#6fe0cf";
  }

  function getVibrationOffset(strength) {
    if (strength <= 0.01) return { x: 0, y: 0 };
    const amp = strength * 5.5;
    return {
      x: (Math.random() - 0.5) * 2 * amp,
      y: (Math.random() - 0.5) * 2 * amp
    };
  }

  function drawPressurePipes() {
    const vib = getVibrationOffset(gameState.centerVibration);
    const pipeY = 314 + vib.y;
    const segments = [
      { x1: 348, x2: 414, dir: 1 },
      { x1: 652, x2: 586, dir: -1 }
    ];

    const flowColor = getPressureColor(gameState.pressure);

    for (const seg of segments) {
      const startX = Math.min(seg.x1, seg.x2) + vib.x;
      const len = Math.abs(seg.x2 - seg.x1);

      const pipeGrad = ctx.createLinearGradient(0, pipeY - 12, 0, pipeY + 12);
      pipeGrad.addColorStop(0, "#755a2e");
      pipeGrad.addColorStop(0.35, "#c59f59");
      pipeGrad.addColorStop(0.7, "#846736");
      pipeGrad.addColorStop(1, "#433218");
      ctx.fillStyle = pipeGrad;
      ctx.fillRect(startX, pipeY - 11, len, 22);

      ctx.fillStyle = "#061522";
      ctx.fillRect(startX + 4, pipeY - 5, len - 8, 10);

      ctx.save();
      ctx.beginPath();
      ctx.rect(startX + 4, pipeY - 5, len - 8, 10);
      ctx.clip();

      ctx.fillStyle = flowColor;
      ctx.globalAlpha = 0.72;
      const step = 18;
      for (let offset = -step; offset < len + step; offset += step) {
        const px =
          seg.dir === 1
            ? startX + ((offset + gameState.flowPulseOffset) % (len + step)) - 8
            : startX + len - ((offset + gameState.flowPulseOffset) % (len + step));
        ctx.fillRect(px, pipeY - 3, 8, 6);
      }
      ctx.restore();

      ctx.fillStyle = "#b8914e";
      ctx.strokeStyle = "#2b1f0d";
      ctx.lineWidth = 1;
      for (const fx of [startX, startX + len - 7]) {
        ctx.fillRect(fx, pipeY - 15, 7, 30);
        ctx.strokeRect(fx, pipeY - 15, 7, 30);
      }
    }

    const riserGrad = ctx.createLinearGradient(488, 0, 512, 0);
    riserGrad.addColorStop(0, "#4b381b");
    riserGrad.addColorStop(0.5, "#b7904d");
    riserGrad.addColorStop(1, "#413016");
    ctx.fillStyle = riserGrad;
    ctx.fillRect(489 + vib.x, 362 + vib.y, 22, 120);

    ctx.fillStyle = gameState.centerFlash > 0.15 ? "#3a1e24" : "#162d3f";
    ctx.strokeStyle = gameState.centerEddyWarning ? "#f0b44c" : "#c59f59";
    ctx.lineWidth = 2;
    drawRoundedRect(464 + vib.x, 368 + vib.y, 72, 42, 6, true, true);

    ctx.fillStyle = "#a9dbe0";
    ctx.font = "700 10px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("MANIFOLD", 500 + vib.x, 386 + vib.y);
    ctx.fillStyle = flowColor;
    ctx.font = "700 10px 'Consolas', monospace";
    ctx.fillText("COUPLED", 500 + vib.x, 400 + vib.y);
  }

  function drawCentralPressureGauge() {
    const vib = getVibrationOffset(gameState.centerVibration);
    const { x, y, radius } = GAUGE_LAYOUT;
    const pressure = gameState.pressure;

    ctx.save();
    ctx.translate(x + vib.x, y + vib.y);

    if (pressure >= PRESSURE_DANGER || gameState.centerFlash > 0.1) {
      const pulse = 0.32 + 0.18 * Math.sin(gameState.ambientTime * 9);
      const alertGlow = ctx.createRadialGradient(0, 0, radius - 4, 0, 0, radius + 28);
      alertGlow.addColorStop(0, `rgba(239, 83, 80, ${Math.max(pulse, gameState.centerFlash * 0.5)})`);
      alertGlow.addColorStop(1, "rgba(239, 83, 80, 0)");
      ctx.fillStyle = alertGlow;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 28, 0, Math.PI * 2);
      ctx.fill();
    } else if (pressure >= PRESSURE_CAUTION || gameState.centerEddyWarning) {
      const warnGlow = ctx.createRadialGradient(0, 0, radius - 4, 0, 0, radius + 20);
      warnGlow.addColorStop(0, "rgba(240, 180, 76, 0.24)");
      warnGlow.addColorStop(1, "rgba(240, 180, 76, 0)");
      ctx.fillStyle = warnGlow;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 20, 0, Math.PI * 2);
      ctx.fill();
    }

    const bezelGrad = ctx.createLinearGradient(-radius, -radius, radius, radius);
    bezelGrad.addColorStop(0, "#e8cf97");
    bezelGrad.addColorStop(0.5, "#9c7838");
    bezelGrad.addColorStop(1, "#59411b");
    ctx.fillStyle = bezelGrad;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 9, 0, Math.PI * 2);
    ctx.fill();

    const faceGrad = ctx.createRadialGradient(0, -16, 10, 0, 0, radius);
    faceGrad.addColorStop(0, "#112b40");
    faceGrad.addColorStop(1, "#06131f");
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    const startAngle = Math.PI * 0.75;
    const totalSpan = Math.PI * 1.5;
    const arcR = radius - 14;

    const cautionFrac = PRESSURE_CAUTION / PRESSURE_MAX;
    const redlineFrac = PRESSURE_REDLINE / PRESSURE_MAX;

    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(111, 224, 207, 0.72)";
    ctx.beginPath();
    ctx.arc(0, 0, arcR, startAngle, startAngle + totalSpan * cautionFrac);
    ctx.stroke();

    ctx.strokeStyle = "rgba(240, 180, 76, 0.85)";
    ctx.beginPath();
    ctx.arc(0, 0, arcR, startAngle + totalSpan * cautionFrac, startAngle + totalSpan * redlineFrac);
    ctx.stroke();

    ctx.strokeStyle = "rgba(239, 83, 80, 0.94)";
    ctx.beginPath();
    ctx.arc(0, 0, arcR, startAngle + totalSpan * redlineFrac, startAngle + totalSpan);
    ctx.stroke();

    for (let v = 0; v <= PRESSURE_MAX; v += 10) {
      const frac = v / PRESSURE_MAX;
      const ang = startAngle + frac * totalSpan;
      const isMajor = v % 30 === 0;
      const isRedlineTick = v === PRESSURE_REDLINE;

      const inner = radius - (isMajor ? 24 : 19);
      const outer = radius - 8;

      ctx.strokeStyle = isRedlineTick ? "#ff6b6b" : isMajor ? "#e2eff5" : "rgba(169, 219, 224, 0.45)";
      ctx.lineWidth = isRedlineTick ? 2.5 : isMajor ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
      ctx.lineTo(Math.cos(ang) * outer, Math.sin(ang) * outer);
      ctx.stroke();

      if (isMajor) {
        const lx = Math.cos(ang) * (radius - 34);
        const ly = Math.sin(ang) * (radius - 34);
        ctx.fillStyle = v >= PRESSURE_REDLINE ? "#ff8a80" : "#b8d6e3";
        ctx.font = "600 10px 'Consolas', monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(v), lx, ly);
      }
    }

    const redAng = startAngle + redlineFrac * totalSpan;
    ctx.fillStyle = "#ff6b6b";
    ctx.font = "700 8px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("REDLINE", Math.cos(redAng) * (radius - 48), Math.sin(redAng) * (radius - 48) + 10);

    ctx.fillStyle = "#e8cf97";
    ctx.font = "700 10px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PRESSURE", 0, -24);

    const needleFrac = clamp(pressure / PRESSURE_MAX, 0, 1);
    const needleAngle = startAngle + needleFrac * totalSpan;
    ctx.save();
    ctx.rotate(needleAngle);
    ctx.fillStyle = "#ff7657";
    ctx.beginPath();
    ctx.moveTo(-12, -3);
    ctx.lineTo(radius - 18, 0);
    ctx.lineTo(-12, 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#e8cf97";
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#4b381b";
    ctx.lineWidth = 2;
    ctx.stroke();

    const statusColor = getPressureColor(pressure);
    ctx.fillStyle = "rgba(4, 15, 25, 0.9)";
    ctx.strokeStyle = "rgba(197, 159, 89, 0.45)";
    ctx.lineWidth = 1;
    drawRoundedRect(-38, 32, 76, 25, 4, true, true);

    ctx.fillStyle = statusColor;
    ctx.font = "700 14px 'Consolas', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${pressure.toFixed(0)} PSI`, 0, 45);

    const statusText =
      pressure >= PRESSURE_DANGER
        ? "CRITICAL!"
        : pressure >= PRESSURE_CAUTION
        ? "HIGH PRESSURE"
        : "PRESSURE SAFE";
    ctx.fillStyle = statusColor;
    ctx.font = "700 11px 'Segoe UI', sans-serif";
    ctx.fillText(statusText, 0, radius + 24);

    ctx.restore();
  }

  // =========================================================================
  // Scene Rendering: Mechanical Tachometer Units (Shaft + Coupled Flywheel)
  // =========================================================================
  function drawTachometerUnit(unitKey) {
    const layout = UNIT_LAYOUT[unitKey];
    const unit = gameState.units[unitKey];
    const vib = getVibrationOffset(unit.vibration);
    const isSelected = gameState.selectedUnit === unitKey && gameState.screen === "playing";
    const isHovered = gameState.hoveredUnit === unitKey && gameState.screen === "playing";

    const isUnitDanger =
      unit.flywheelRpm >= FLYWHEEL_DANGER_RPM ||
      unit.shaftRpm >= FLYWHEEL_REDLINE_RPM ||
      unit.flash > 0.25;
    const isUnitCaution =
      !isUnitDanger &&
      (unit.flywheelRpm >= FLYWHEEL_CAUTION_RPM ||
        unit.shaftRpm >= FLYWHEEL_CAUTION_RPM ||
        unit.eddyWarning);

    const cx = layout.x + vib.x;
    const cy = layout.y + vib.y;
    const leftEdge = cx - layout.w / 2;
    const topEdge = cy - layout.h / 2;

    ctx.save();

    if (isUnitDanger) {
      const pulse = 0.45 + 0.35 * Math.sin(gameState.ambientTime * 10);
      ctx.shadowColor = `rgba(239, 83, 80, ${Math.max(pulse, unit.flash * 0.85)})`;
      ctx.shadowBlur = 24;
    } else if (unit.eddyWarning) {
      ctx.shadowColor = "rgba(240, 180, 76, 0.45)";
      ctx.shadowBlur = 18;
    } else if (isSelected) {
      ctx.shadowColor = "rgba(111, 224, 207, 0.42)";
      ctx.shadowBlur = 20;
    }

    const panelGrad = ctx.createLinearGradient(leftEdge, topEdge, leftEdge, topEdge + layout.h);
    panelGrad.addColorStop(0, "#0e263b");
    panelGrad.addColorStop(1, "#071625");
    ctx.fillStyle = panelGrad;

    if (isUnitDanger) {
      ctx.strokeStyle = "#ef5350";
      ctx.lineWidth = 2.5;
    } else if (isUnitCaution) {
      ctx.strokeStyle = "#f0b44c";
      ctx.lineWidth = isSelected ? 2.5 : 2;
    } else if (isSelected) {
      ctx.strokeStyle = "#6fe0cf";
      ctx.lineWidth = 2.5;
    } else if (isHovered) {
      ctx.strokeStyle = "rgba(232, 207, 151, 0.65)";
      ctx.lineWidth = 1.5;
    } else {
      ctx.strokeStyle = "rgba(197, 159, 89, 0.32)";
      ctx.lineWidth = 1.5;
    }

    drawRoundedRect(leftEdge, topEdge, layout.w, layout.h, 12, true, true);
    ctx.shadowBlur = 0;

    if (unit.flash > 0.02) {
      ctx.fillStyle = `rgba(239, 83, 80, ${unit.flash * 0.25})`;
      drawRoundedRect(leftEdge, topEdge, layout.w, layout.h, 12, true, false);
    }

    const rivetInset = 10;
    const rivetPositions = [
      [leftEdge + rivetInset, topEdge + rivetInset],
      [leftEdge + layout.w - rivetInset, topEdge + rivetInset],
      [leftEdge + rivetInset, topEdge + layout.h - rivetInset],
      [leftEdge + layout.w - rivetInset, topEdge + layout.h - rivetInset]
    ];
    ctx.fillStyle = isSelected ? "#6fe0cf" : "rgba(197, 159, 89, 0.55)";
    for (const [rx, ry] of rivetPositions) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    if (isSelected) {
      drawSelectionBrackets(leftEdge - 5, topEdge - 5, layout.w + 10, layout.h + 10);
    }

    ctx.fillStyle = "#e8cf97";
    ctx.font = "700 13px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(layout.label, cx, topEdge + 25);

    if (isSelected) {
      ctx.fillStyle = "rgba(111, 224, 207, 0.18)";
      ctx.strokeStyle = "#6fe0cf";
      ctx.lineWidth = 1;
      drawRoundedRect(cx - 58, topEdge - 11, 116, 20, 10, true, true);
      ctx.fillStyle = "#8bf2e4";
      ctx.font = "700 10px 'Segoe UI', sans-serif";
      ctx.fillText("SELECTED [◄ / ►]", cx, topEdge + 2);
    } else if (gameState.screen === "playing") {
      ctx.fillStyle = "rgba(158, 187, 201, 0.72)";
      ctx.font = "600 10px 'Segoe UI', sans-serif";
      ctx.fillText(`CLICK OR PRESS ${unitKey === "left" ? "A" : "D"}`, cx, topEdge + 41);
    }

    drawDriveShaftAssembly(cx, topEdge + 80, unit);
    drawFlywheelAssembly(cx, topEdge + 214, unit);

    ctx.restore();
  }

  function drawSelectionBrackets(x, y, w, h) {
    const len = 18;
    ctx.strokeStyle = "#8bf2e4";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y + len); ctx.lineTo(x, y); ctx.lineTo(x + len, y);
    ctx.moveTo(x + w - len, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + len);
    ctx.moveTo(x, y + h - len); ctx.lineTo(x, y + h); ctx.lineTo(x + len, y + h);
    ctx.moveTo(x + w - len, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - len);
    ctx.stroke();
  }

  function drawDriveShaftAssembly(cx, cy, unit) {
    const shaftW = 196;
    const shaftH = 22;
    const x0 = cx - shaftW / 2;

    ctx.fillStyle = "#223b4f";
    ctx.strokeStyle = "#c59f59";
    ctx.lineWidth = 1.5;
    drawRoundedRect(x0 - 12, cy - 16, 16, 32, 3, true, true);
    drawRoundedRect(x0 + shaftW - 4, cy - 16, 16, 32, 3, true, true);

    const shaftGrad = ctx.createLinearGradient(0, cy - shaftH / 2, 0, cy + shaftH / 2);
    shaftGrad.addColorStop(0, "#4e6d82");
    shaftGrad.addColorStop(0.35, "#a7c4d6");
    shaftGrad.addColorStop(0.7, "#56748a");
    shaftGrad.addColorStop(1, "#253947");
    ctx.fillStyle = shaftGrad;
    ctx.fillRect(x0, cy - shaftH / 2, shaftW, shaftH);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, cy - shaftH / 2, shaftW, shaftH);
    ctx.clip();

    const phase = (unit.shaftAngle / (Math.PI * 2)) * 28;
    ctx.strokeStyle = "rgba(10, 26, 40, 0.65)";
    ctx.lineWidth = 4;
    for (let sx = x0 - 30 + phase; sx < x0 + shaftW + 30; sx += 28) {
      ctx.beginPath();
      ctx.moveTo(sx, cy - shaftH / 2 - 2);
      ctx.lineTo(sx + 14, cy + shaftH / 2 + 2);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = "#c59f59";
    ctx.fillRect(cx - 12, cy - 14, 24, 28);
    ctx.strokeStyle = "#3a2b12";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - 12, cy - 14, 24, 28);

    ctx.fillStyle = "#7a6133";
    ctx.fillRect(cx - 4, cy + 14, 8, 40);

    const rpmFrac = clamp(unit.shaftRpm / SHAFT_MAX_RPM, 0, 1);
    const barW = 186;
    const barX = cx - barW / 2;
    const barY = cy + 23;

    ctx.fillStyle = "#04111c";
    ctx.strokeStyle = "rgba(169, 219, 224, 0.25)";
    ctx.lineWidth = 1;
    drawRoundedRect(barX, barY, barW, 8, 4, true, true);

    const barColor =
      unit.shaftRpm >= FLYWHEEL_REDLINE_RPM
        ? "#ef5350"
        : unit.shaftRpm >= FLYWHEEL_CAUTION_RPM
        ? "#f0b44c"
        : "#6fe0cf";
    ctx.fillStyle = barColor;
    if (rpmFrac > 0) {
      drawRoundedRect(barX + 1, barY + 1, Math.max(4, (barW - 2) * rpmFrac), 6, 3, true, false);
    }

    ctx.fillStyle = unit.shaftRpm >= FLYWHEEL_REDLINE_RPM ? "#ff8a80" : "#d8eaf2";
    ctx.font = "700 12px 'Consolas', monospace";
    ctx.textAlign = "center";
    ctx.fillText(`SHAFT: ${Math.round(unit.shaftRpm)} RPM`, cx, cy - 22);
  }

  function drawFlywheelAssembly(cx, cy, unit) {
    const wheelR = 60;
    const arcR = wheelR + 14;

    const startAngle = Math.PI * 0.805;
    const totalSpan = Math.PI * 1.39;
    const safeFrac = FLYWHEEL_REDLINE_RPM / FLYWHEEL_MAX_RPM;
    const speedFrac = clamp(unit.flywheelRpm / FLYWHEEL_MAX_RPM, 0, 1);
    const isDanger = unit.flywheelRpm >= FLYWHEEL_DANGER_RPM;
    const isCaution = !isDanger && unit.flywheelRpm >= FLYWHEEL_CAUTION_RPM;

    ctx.lineWidth = 8;
    ctx.strokeStyle = "rgba(10, 26, 40, 0.85)";
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, startAngle, startAngle + totalSpan);
    ctx.stroke();

    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(111, 224, 207, 0.35)";
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, startAngle, startAngle + totalSpan * safeFrac);
    ctx.stroke();

    ctx.strokeStyle = "rgba(239, 83, 80, 0.78)";
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, startAngle + totalSpan * safeFrac, startAngle + totalSpan);
    ctx.stroke();

    ctx.strokeStyle = isDanger ? "#ff5e57" : isCaution ? "#f0b44c" : "#6fe0cf";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, startAngle, startAngle + totalSpan * speedFrac);
    ctx.stroke();

    const redTickAng = startAngle + totalSpan * safeFrac;
    ctx.strokeStyle = "#ff8a80";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(redTickAng) * (arcR - 6), cy + Math.sin(redTickAng) * (arcR - 6));
    ctx.lineTo(cx + Math.cos(redTickAng) * (arcR + 7), cy + Math.sin(redTickAng) * (arcR + 7));
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(unit.flywheelAngle);

    ctx.fillStyle = "#061523";
    ctx.beginPath();
    ctx.arc(0, 0, wheelR - 4, 0, Math.PI * 2);
    ctx.fill();

    const spokeCount = 6;
    for (let i = 0; i < spokeCount; i++) {
      const ang = (i / spokeCount) * Math.PI * 2;
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = i === 0 ? "#cfa866" : "#4f6d82";
      ctx.fillRect(-4.5, -wheelR + 8, 9, wheelR - 14);
      ctx.restore();
    }

    ctx.strokeStyle = isDanger ? "#ef5350" : isCaution ? "#f0b44c" : "#c59f59";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, wheelR - 6, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#2c4559";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, wheelR - 1, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#e8cf97";
    for (let i = 0; i < 12; i++) {
      const bAng = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(bAng) * (wheelR - 6), Math.sin(bAng) * (wheelR - 6), 2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#e8cf97";
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#172e40";
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    const zoneLabel = isDanger
      ? "DANGER: NEAR REDLINE"
      : isCaution
      ? "CAUTION ZONE"
      : unit.flywheelRpm < FLYWHEEL_SAFE_MIN
      ? "LOW OUTPUT"
      : "SAFE ZONE";
    const zoneColor = isDanger
      ? "#ff6b6b"
      : isCaution
      ? "#f0b44c"
      : unit.flywheelRpm < FLYWHEEL_SAFE_MIN
      ? "#9ebbc9"
      : "#6fe0cf";

    ctx.fillStyle = "#e2eff5";
    ctx.font = "700 12px 'Consolas', monospace";
    ctx.textAlign = "center";
    ctx.fillText(`FLYWHEEL: ${Math.round(unit.flywheelRpm)} RPM`, cx, cy + wheelR + 24);

    ctx.fillStyle = zoneColor;
    ctx.font = "700 10px 'Segoe UI', sans-serif";
    ctx.fillText(zoneLabel, cx, cy + wheelR + 40);
  }

  // =========================================================================
  // HUD Rendering (Top Telemetry, Level 2 Eddy Tracker & Bottom Controls)
  // =========================================================================
  function formatTime(seconds) {
    const s = Math.max(0, Math.ceil(seconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function getRpmColor(rpm) {
    if (rpm >= FLYWHEEL_DANGER_RPM) return "#ff6b6b";
    if (rpm >= FLYWHEEL_CAUTION_RPM) return "#f0b44c";
    if (rpm < FLYWHEEL_SAFE_MIN) return "#9ebbc9";
    return "#6fe0cf";
  }

  function drawTopHud() {
    const left = gameState.units.left;
    const right = gameState.units.right;
    const isL2 = gameState.level === 2;

    ctx.fillStyle = "rgba(4, 16, 28, 0.88)";
    ctx.strokeStyle = isL2 ? "rgba(130, 228, 248, 0.42)" : "rgba(197, 159, 89, 0.38)";
    ctx.lineWidth = 1.2;
    drawRoundedRect(16, 10, WIDTH - 32, 86, 10, true, true);

    // 1. Remaining Time
    const timeColor =
      gameState.screen === "playing" && gameState.timeRemaining <= 10
        ? "#ff6b6b"
        : gameState.screen === "playing" && gameState.timeRemaining <= 20
        ? "#f0b44c"
        : "#8bf2e4";

    ctx.fillStyle = "#9ebbc9";
    ctx.font = "700 10px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("TIME REMAINING", 34, 27);
    ctx.fillStyle = timeColor;
    ctx.font = "700 20px 'Consolas', monospace";
    ctx.fillText(formatTime(gameState.timeRemaining), 34, 48);

    // 2. Stability Meter
    const stabX = 185;
    const stabW = 240;
    const stabColor =
      gameState.stabilityStatus === "CRITICAL"
        ? "#ef5350"
        : gameState.stabilityStatus === "UNSTABLE"
        ? "#f0b44c"
        : gameState.stabilityStatus === "LOW OUTPUT"
        ? "#9ebbc9"
        : "#6fe0cf";

    ctx.fillStyle = "#9ebbc9";
    ctx.font = "700 10px 'Segoe UI', sans-serif";
    ctx.fillText("STABILITY METER", stabX, 27);

    ctx.fillStyle = stabColor;
    ctx.textAlign = "right";
    ctx.fillText(`${Math.round(gameState.stability)}%  (${gameState.stabilityStatus})`, stabX + stabW, 27);

    ctx.fillStyle = "#061522";
    ctx.strokeStyle = "rgba(169, 219, 224, 0.25)";
    ctx.lineWidth = 1;
    drawRoundedRect(stabX, 34, stabW, 14, 7, true, true);

    const stabFrac = clamp(gameState.stability / 100, 0, 1);
    if (stabFrac > 0) {
      ctx.fillStyle = stabColor;
      drawRoundedRect(stabX + 2, 36, Math.max(6, (stabW - 4) * stabFrac), 10, 5, true, false);
    }

    // 3. Score
    ctx.textAlign = "left";
    ctx.fillStyle = "#9ebbc9";
    ctx.font = "700 10px 'Segoe UI', sans-serif";
    ctx.fillText("SCORE", 475, 27);
    ctx.fillStyle = "#e8cf97";
    ctx.font = "700 20px 'Consolas', monospace";
    ctx.fillText(String(Math.round(gameState.score)).padStart(4, "0"), 475, 48);

    const rateLabel =
      gameState.scoreRate >= 0
        ? `+${Math.round(gameState.scoreRate)}/s`
        : `${Math.round(gameState.scoreRate)}/s`;
    ctx.fillStyle = gameState.scoreRate >= 0 ? "#6fe0cf" : "#ff6b6b";
    ctx.font = "700 11px 'Consolas', monospace";
    ctx.fillText(rateLabel, 548, 47);

    // 4. Level Title Badge
    ctx.textAlign = "right";
    ctx.fillStyle = isL2 ? "#8ce8f7" : "#e8cf97";
    ctx.font = "700 11px 'Segoe UI', sans-serif";
    ctx.fillText(
      isL2 ? "LEVEL 2: RECEDING MOON-TIDE – PRESSURE FINALE" : "LEVEL 1: SHELTERED COVE – CALIBRATION",
      WIDTH - 34,
      27
    );
    ctx.fillStyle = "#a9dbe0";
    ctx.font = "600 11px 'Segoe UI', sans-serif";
    ctx.fillText("Keep Flywheels < 720 RPM  &  Pressure < 90 PSI", WIDTH - 34, 46);

    ctx.strokeStyle = "rgba(127, 212, 203, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(28, 57);
    ctx.lineTo(WIDTH - 28, 57);
    ctx.stroke();

    // Row 2: Telemetry Cells
    const telemetry = [
      { label: "LEFT SHAFT",     value: `${Math.round(left.shaftRpm)} RPM`,     color: getRpmColor(left.shaftRpm) },
      { label: "LEFT FLYWHEEL",  value: `${Math.round(left.flywheelRpm)} RPM`,  color: getRpmColor(left.flywheelRpm) },
      { label: "PRESSURE",       value: `${gameState.pressure.toFixed(0)} PSI`, color: getPressureColor(gameState.pressure) },
      { label: "RIGHT FLYWHEEL", value: `${Math.round(right.flywheelRpm)} RPM`, color: getRpmColor(right.flywheelRpm) },
      { label: "RIGHT SHAFT",    value: `${Math.round(right.shaftRpm)} RPM`,    color: getRpmColor(right.shaftRpm) }
    ];

    const cellW = (WIDTH - 56) / telemetry.length;
    ctx.textAlign = "center";
    for (let i = 0; i < telemetry.length; i++) {
      const cx = 28 + cellW * i + cellW / 2;
      ctx.fillStyle = "#89a9ba";
      ctx.font = "700 9px 'Segoe UI', sans-serif";
      ctx.fillText(telemetry[i].label, cx, 71);
      ctx.fillStyle = telemetry[i].color;
      ctx.font = "700 13px 'Consolas', monospace";
      ctx.fillText(telemetry[i].value, cx, 87);
    }

    if (isL2 && gameState.screen === "playing") {
      drawEddyHudTracker();
    } else if (gameState.screen === "playing" && gameState.warningLevel !== "none") {
      const isDanger = gameState.warningLevel === "danger";
      const alpha = isDanger ? 0.65 + 0.3 * Math.sin(gameState.ambientTime * 11) : 0.88;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = isDanger ? "rgba(115, 22, 22, 0.92)" : "rgba(92, 62, 16, 0.9)";
      ctx.strokeStyle = isDanger ? "#ff6b6b" : "#f0b44c";
      ctx.lineWidth = 1.5;
      drawRoundedRect(260, 102, 480, 26, 6, true, true);

      ctx.fillStyle = isDanger ? "#ffd4d4" : "#ffe7b8";
      ctx.font = "700 11px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`⚠  ${gameState.warningText}`, WIDTH / 2, 115);
      ctx.restore();
    }
  }

  function drawEddyHudTracker() {
    const tx = 358;
    const ty = 101;
    const tw = 284;
    const th = 28;

    ctx.fillStyle = "rgba(4, 17, 29, 0.9)";
    ctx.strokeStyle =
      gameState.eddyAlertLevel === "impact"
        ? "#ff6b6b"
        : gameState.eddyAlertLevel === "approach"
        ? "#f0b44c"
        : "rgba(130, 228, 248, 0.38)";
    ctx.lineWidth = 1.2;
    drawRoundedRect(tx, ty, tw, th, 6, true, true);

    const leftWarn = gameState.units.left.eddyWarning || gameState.units.left.flash > 0.1;
    const rightWarn = gameState.units.right.eddyWarning || gameState.units.right.flash > 0.1;
    const centerWarn = gameState.centerEddyWarning || gameState.centerFlash > 0.1;

    ctx.font = "700 9px 'Segoe UI', sans-serif";
    ctx.textBaseline = "middle";

    ctx.textAlign = "left";
    ctx.fillStyle = leftWarn ? "#ff8a80" : "#7fa5b8";
    ctx.fillText(leftWarn ? "◄ PORT!" : "◄ PORT", tx + 8, ty + 14);

    ctx.textAlign = "right";
    ctx.fillStyle = rightWarn ? "#ff8a80" : "#7fa5b8";
    ctx.fillText(rightWarn ? "STBD! ►" : "STBD ►", tx + tw - 8, ty + 14);

    const trackX = tx + 62;
    const trackW = tw - 124;
    ctx.strokeStyle = "rgba(130, 228, 248, 0.25)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(trackX, ty + 14);
    ctx.lineTo(trackX + trackW, ty + 14);
    ctx.stroke();

    ctx.fillStyle = centerWarn ? "#ff8a80" : "rgba(232, 207, 151, 0.65)";
    ctx.fillRect(trackX + trackW / 2 - 1, ty + 8, 2, 12);

    for (const eddy of gameState.eddies) {
      const normX = clamp(eddy.x / WIDTH, 0, 1);
      const bx = trackX + normX * trackW;
      const dirArrow = eddy.vx >= 0 ? 1 : -1;

      ctx.fillStyle = eddy.approachingTarget ? "#f0b44c" : "#8ce8f7";
      ctx.beginPath();
      ctx.arc(bx, ty + 14, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = eddy.approachingTarget ? "#f0b44c" : "#8ce8f7";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(bx, ty + 14);
      ctx.lineTo(bx + dirArrow * 7, ty + 14);
      ctx.stroke();
    }

    // Prioritize critical RPM/pressure danger banner, else show eddy alerts
    const bannerText =
      gameState.warningLevel === "danger"
        ? gameState.warningText
        : gameState.eddyAlertLevel !== "none"
        ? gameState.eddyAlertText
        : gameState.warningLevel !== "none"
        ? gameState.warningText
        : "";

    if (bannerText) {
      const isUrgent =
        gameState.eddyAlertLevel === "impact" || gameState.warningLevel === "danger";
      const alpha = isUrgent ? 0.68 + 0.3 * Math.sin(gameState.ambientTime * 11) : 0.9;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = isUrgent ? "rgba(115, 22, 22, 0.92)" : "rgba(92, 62, 16, 0.9)";
      ctx.strokeStyle = isUrgent ? "#ff6b6b" : "#f0b44c";
      ctx.lineWidth = 1.4;
      drawRoundedRect(310, 133, 380, 22, 6, true, true);

      ctx.fillStyle = isUrgent ? "#ffd4d4" : "#ffe7b8";
      ctx.font = "700 10px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`⚠  ${bannerText}`, WIDTH / 2, 144);
      ctx.restore();
    }
  }

  function drawHudBanner() {
    ctx.fillStyle = "rgba(4, 17, 28, 0.84)";
    ctx.strokeStyle = "rgba(127, 212, 203, 0.28)";
    ctx.lineWidth = 1;
    drawRoundedRect(110, HEIGHT - 44, WIDTH - 220, 30, 8, true, true);

    const activeLabel = UNIT_LAYOUT[gameState.selectedUnit].shortLabel;
    ctx.fillStyle = "#a9dbe0";
    ctx.font = "600 12px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `Active: ${activeLabel}   |   [A / D] or Click Unit: Select   |   [◄ / ►] Adjust Shaft RPM`,
      WIDTH / 2,
      HEIGHT - 29
    );
  }

  // =========================================================================
  // Overlay Screens: L1 Intro, L2 Intro, Lose, L1 Win, L2 Win ("Halcyon Achieved!")
  // =========================================================================
  function drawButton(id, x, y, w, h, label, variant = "primary", onClick = null, disabled = false) {
    const isHovered = !disabled && gameState.hoveredButtonId === id;
    gameState.activeButtons.push({ id, x, y, w, h, onClick, disabled });

    ctx.save();
    if (disabled) {
      ctx.fillStyle = "rgba(18, 35, 50, 0.72)";
      ctx.strokeStyle = "rgba(158, 187, 201, 0.25)";
    } else if (variant === "primary") {
      ctx.fillStyle = isHovered ? "#84ede0" : "#5ecbc0";
      ctx.strokeStyle = "#e8cf97";
    } else {
      ctx.fillStyle = isHovered ? "#254963" : "#163147";
      ctx.strokeStyle = isHovered ? "#e8cf97" : "rgba(232, 207, 151, 0.55)";
    }
    ctx.lineWidth = 1.8;
    drawRoundedRect(x, y, w, h, 8, true, true);

    ctx.fillStyle = disabled
      ? "rgba(158, 187, 201, 0.5)"
      : variant === "primary"
      ? "#041621"
      : "#e8cf97";
    ctx.font = "700 13px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  }

  function drawOverlayCard(title, subtitle, accentColor, height = 340, tint = "default") {
    ctx.fillStyle = tint === "lose" ? "rgba(26, 4, 8, 0.72)" : "rgba(3, 12, 20, 0.68)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const cardW = 610;
    const cardH = height;
    const cardX = (WIDTH - cardW) / 2;
    const cardY = (HEIGHT - cardH) / 2;

    const cardGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
    if (tint === "lose") {
      cardGrad.addColorStop(0, "rgba(44, 14, 20, 0.96)");
      cardGrad.addColorStop(1, "rgba(20, 6, 10, 0.98)");
    } else if (tint === "victory") {
      cardGrad.addColorStop(0, "rgba(10, 42, 56, 0.97)");
      cardGrad.addColorStop(1, "rgba(5, 21, 32, 0.98)");
    } else {
      cardGrad.addColorStop(0, "rgba(11, 33, 51, 0.96)");
      cardGrad.addColorStop(1, "rgba(5, 17, 29, 0.98)");
    }
    ctx.fillStyle = cardGrad;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.2;
    drawRoundedRect(cardX, cardY, cardW, cardH, 14, true, true);

    ctx.fillStyle = accentColor;
    ctx.font = "700 22px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(title, WIDTH / 2, cardY + 46);

    ctx.fillStyle = tint === "lose" ? "#ffb3b3" : "#a9dbe0";
    ctx.font = "600 13px 'Segoe UI', sans-serif";
    ctx.fillText(subtitle, WIDTH / 2, cardY + 72);

    ctx.strokeStyle = tint === "lose" ? "rgba(239, 83, 80, 0.35)" : "rgba(197, 159, 89, 0.32)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardX + 44, cardY + 90);
    ctx.lineTo(cardX + cardW - 44, cardY + 90);
    ctx.stroke();

    return { cardX, cardY, cardW, cardH };
  }

  function drawIntroScreen() {
    const { cardY, cardH } = drawOverlayCard(
      "Sheltered Cove – Calibration",
      "LEVEL 1 BRIEFING  •  90 SECOND GOVERNOR TEST",
      "#e8cf97",
      366
    );

    ctx.textAlign = "center";
    ctx.fillStyle = "#e2eff5";
    ctx.font = "500 14px 'Segoe UI', sans-serif";
    ctx.fillText("Stabilize both Port and Starboard tachometer shafts for 90 seconds.", WIDTH / 2, cardY + 124);
    ctx.fillText("Both shafts drive the coupled flywheels and central pressure manifold.", WIDTH / 2, cardY + 148);

    ctx.fillStyle = "#6fe0cf";
    ctx.font = "700 13px 'Segoe UI', sans-serif";
    ctx.fillText("SAFE TARGETS:  Flywheels < 720 RPM   •   Central Pressure < 90 PSI", WIDTH / 2, cardY + 184);

    ctx.fillStyle = "#9ebbc9";
    ctx.font = "600 12px 'Segoe UI', sans-serif";
    ctx.fillText("• Press A / D or Click a unit to select Port or Starboard", WIDTH / 2, cardY + 218);
    ctx.fillText("• Hold Left / Right Arrow keys to decrease or increase shaft RPM", WIDTH / 2, cardY + 240);
    ctx.fillText("• Keep RPM steady in the safe zone to boost Stability & Score", WIDTH / 2, cardY + 262);

    drawButton(
      "start_level1",
      WIDTH / 2 - 235,
      cardY + cardH - 68,
      215,
      44,
      "START LEVEL 1",
      "primary",
      () => resetLevel1(true)
    );

    drawButton(
      "start_level2_locked",
      WIDTH / 2 + 5,
      cardY + cardH - 68,
      230,
      44,
      gameState.level1Completed ? "PLAY LEVEL 2" : "LEVEL 2 LOCKED",
      "secondary",
      () => openLevel2Intro(),
      !gameState.level1Completed
    );
  }

  function drawLevel2IntroScreen() {
    const { cardY, cardH } = drawOverlayCard(
      "Receding Moon-Tide – Pressure Finale",
      "LEVEL 2 BRIEFING  •  100 SECOND EDDY CHALLENGE",
      "#8ce8f7",
      374
    );

    ctx.textAlign = "center";
    ctx.fillStyle = "#e2eff5";
    ctx.font = "500 14px 'Segoe UI', sans-serif";
    ctx.fillText("Swirling moon-tide eddies now sweep across the cove and strike the rigs.", WIDTH / 2, cardY + 124);
    ctx.fillText("Eddy collisions disturb shaft speeds and spike central manifold pressure!", WIDTH / 2, cardY + 148);

    ctx.fillStyle = "#f0b44c";
    ctx.font = "700 13px 'Segoe UI', sans-serif";
    ctx.fillText("SURVIVE 100 SECONDS:  Keep Flywheels < 720 RPM  &  Pressure < 90 PSI", WIDTH / 2, cardY + 184);

    ctx.fillStyle = "#9ebbc9";
    ctx.font = "600 12px 'Segoe UI', sans-serif";
    ctx.fillText("• Watch dashed trajectory paths and the HUD Eddy Tracker for incoming hits", WIDTH / 2, cardY + 218);
    ctx.fillText("• Use A / D or Click + Left / Right Arrows to recover after each impact", WIDTH / 2, cardY + 240);
    ctx.fillText("• Eddy speed and disturbance strength increase over the 100s finale", WIDTH / 2, cardY + 262);

    drawButton(
      "back_level1_from_l2",
      WIDTH / 2 - 230,
      cardY + cardH - 68,
      195,
      44,
      "BACK TO LEVEL 1",
      "secondary",
      () => resetLevel1(false)
    );

    drawButton(
      "start_level2",
      WIDTH / 2 - 15,
      cardY + cardH - 68,
      245,
      44,
      "START PRESSURE FINALE",
      "primary",
      () => startLevel2()
    );
  }

  function drawLoseScreen() {
    const isL2 = gameState.level === 2;
    const duration = isL2 ? LEVEL2_DURATION : LEVEL1_DURATION;
    const { cardY, cardH } = drawOverlayCard(
      isL2 ? "Moon-Tide Overpressure – Redline Exceeded" : "Calibration Failed – Redline Exceeded",
      "SYSTEM SHUTDOWN FOR MECHANICAL SAFETY",
      "#ef5350",
      328,
      "lose"
    );

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffd4d4";
    ctx.font = "700 14px 'Segoe UI', sans-serif";
    ctx.fillText(gameState.failureReason, WIDTH / 2, cardY + 128);

    const survived = Math.round(duration - gameState.timeRemaining);
    ctx.fillStyle = "#e2eff5";
    ctx.font = "600 14px 'Consolas', monospace";
    ctx.fillText(
      `Time Survived: ${survived}s / ${duration}s   |   Score: ${Math.round(gameState.score)}   |   Stability: ${Math.round(gameState.stability)}%`,
      WIDTH / 2,
      cardY + 170
    );

    ctx.fillStyle = "#ffb8b8";
    ctx.font = "500 13px 'Segoe UI', sans-serif";
    ctx.fillText(
      isL2
        ? "Tip: Anticipate eddy paths and trim shafts downward before impact spikes hit redline."
        : "Tip: Reduce shaft RPM early when caution warnings appear.",
      WIDTH / 2,
      cardY + 206
    );

    if (isL2) {
      drawButton(
        "play_from_l1_lose",
        WIDTH / 2 - 220,
        cardY + cardH - 68,
        195,
        44,
        "RESTART LEVEL 1",
        "secondary",
        () => resetLevel1(true)
      );
      drawButton(
        "retry_l2_lose",
        WIDTH / 2 + 5,
        cardY + cardH - 68,
        215,
        44,
        "RETRY LEVEL 2",
        "primary",
        () => startLevel2()
      );
    } else {
      drawButton(
        "retry_lose",
        WIDTH / 2 - 105,
        cardY + cardH - 68,
        210,
        44,
        "RETRY LEVEL 1",
        "primary",
        () => resetLevel1(true)
      );
    }
  }

  function drawWinScreen() {
    const { cardY, cardH } = drawOverlayCard(
      "Level 1 Complete!",
      "SHELTERED COVE CALIBRATED  •  LEVEL 2 UNLOCKED",
      "#6fe0cf",
      336,
      "victory"
    );

    ctx.textAlign = "center";
    ctx.fillStyle = "#e2eff5";
    ctx.font = "600 15px 'Segoe UI', sans-serif";
    ctx.fillText("Both coupled flywheels and the pressure manifold stayed within safe limits!", WIDTH / 2, cardY + 128);

    ctx.fillStyle = "#e8cf97";
    ctx.font = "700 17px 'Consolas', monospace";
    ctx.fillText(
      `FINAL SCORE: ${Math.round(gameState.score)}   •   STABILITY: ${Math.round(gameState.stability)}%`,
      WIDTH / 2,
      cardY + 172
    );

    ctx.fillStyle = "#8ce8f7";
    ctx.font = "600 13px 'Segoe UI', sans-serif";
    ctx.fillText("Next: Receding Moon-Tide – Pressure Finale", WIDTH / 2, cardY + 210);

    drawButton(
      "retry_win",
      WIDTH / 2 - 215,
      cardY + cardH - 68,
      180,
      44,
      "RETRY",
      "secondary",
      () => resetLevel1(true)
    );

    drawButton(
      "continue_level2",
      WIDTH / 2 - 10,
      cardY + cardH - 68,
      225,
      44,
      "CONTINUE TO LEVEL 2",
      "primary",
      () => openLevel2Intro()
    );
  }

  function drawLevel2WinScreen() {
    const { cardY, cardH } = drawOverlayCard(
      "Halcyon Achieved!",
      "RECEDING MOON-TIDE MASTERED  •  ALL SHAFTS & PRESSURE GOVERNED",
      "#e8cf97",
      348,
      "victory"
    );

    ctx.textAlign = "center";
    ctx.fillStyle = "#8bf2e4";
    ctx.font = "600 15px 'Segoe UI', sans-serif";
    ctx.fillText("You weathered the receding moon-tide eddies for the full 100 seconds!", WIDTH / 2, cardY + 128);

    ctx.fillStyle = "#e8cf97";
    ctx.font = "700 18px 'Consolas', monospace";
    ctx.fillText(
      `FINAL SCORE: ${Math.round(gameState.score)}   •   STABILITY: ${Math.round(gameState.stability)}%`,
      WIDTH / 2,
      cardY + 172
    );

    ctx.fillStyle = "#a9dbe0";
    ctx.font = "500 13px 'Segoe UI', sans-serif";
    ctx.fillText("The Halcyon Tachometer manifold stands calm above the cove.", WIDTH / 2, cardY + 212);

    drawButton(
      "retry_l2_win",
      WIDTH / 2 - 215,
      cardY + cardH - 68,
      195,
      44,
      "RETRY LEVEL 2",
      "secondary",
      () => startLevel2()
    );

    drawButton(
      "play_again_l1",
      WIDTH / 2 + 5,
      cardY + cardH - 68,
      210,
      44,
      "PLAY AGAIN (LEVEL 1)",
      "primary",
      () => resetLevel1(true)
    );
  }

  // =========================================================================
  // Helper Drawing Utility
  // =========================================================================
  function drawRoundedRect(x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    if (fill) ctx.fill();
    if (stroke) ctx.stroke();
  }

  // =========================================================================
  // Main Render & Single Animation Loop
  // =========================================================================
  function render() {
    gameState.activeButtons = [];

    drawTidepoolBackground(gameState.ambientTime);
    drawPressurePipes();
    drawCentralPressureGauge();
    drawTachometerUnit("left");
    drawTachometerUnit("right");
    drawMechanicalWarningLights();
    drawLevel2Eddies();
    drawSplashParticles();
    drawDangerEdgePulse();
    drawTopHud();
    drawHudBanner();

    if (gameState.screen === "intro") {
      drawIntroScreen();
    } else if (gameState.screen === "level2_intro") {
      drawLevel2IntroScreen();
    } else if (gameState.screen === "lost") {
      drawLoseScreen();
    } else if (gameState.screen === "won") {
      drawWinScreen();
    } else if (gameState.screen === "level2_won") {
      drawLevel2WinScreen();
    }
  }

  let loopStarted = false;
  let lastTimestamp = performance.now();

  function gameLoop(now) {
    const dt = Math.min((now - lastTimestamp) / 1000, 0.05);
    lastTimestamp = now;

    updateSimulation(dt);
    render();

    requestAnimationFrame(gameLoop);
  }

  if (!loopStarted) {
    loopStarted = true;
    requestAnimationFrame(gameLoop);
  }
})();
