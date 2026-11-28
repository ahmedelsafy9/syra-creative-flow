import { BookOpen, Layers, Plus, Settings as SettingsIcon } from "lucide-react";
import { BrandMark } from "../components/bits.tsx";
import { SimulationBar } from "../components/SimulationBar.tsx";
import { UpdateBar } from "../components/UpdateBar.tsx";
import { useRoute, useSource } from "../data/hooks.ts";
import { CourseScreen } from "../screens/CourseScreen.tsx";
import { CoursesScreen } from "../screens/CoursesScreen.tsx";
import { ProductionScreen } from "../screens/ProductionScreen.tsx";
import { SettingsScreen } from "../screens/SettingsScreen.tsx";
import { SkillsScreen } from "../screens/SkillsScreen.tsx";
import { StartScreen } from "../screens/StartScreen.tsx";

export function App() {
  const route = useRoute();
  const source = useSource();
  return (
    <>
      <header className="topbar">
        <a className="brand" href="#/">
          <BrandMark />
          <span>
            SYRA Creative Flow
          </span>
        </a>
        <span className="spacer" />
        {route.name !== "start" && (
          <a className="btn quiet" href="#/" aria-label="New production">
            <Plus /> <span className="hide-s">New production</span>
          </a>
        )}
        <a className="btn quiet" href="#/courses" aria-label="Courses" aria-current={route.name === "courses" || route.name === "course" ? "page" : undefined}>
          <Layers />
          <span className="hide-s">Courses</span>
        </a>
        <a className="btn quiet" href="#/skills" aria-label="Skills" aria-current={route.name === "skills" ? "page" : undefined}>
          <BookOpen />
          <span className="hide-s">Skills</span>
        </a>
        <a className="btn quiet" href="#/settings" aria-label="Settings" aria-current={route.name === "settings" ? "page" : undefined}>
          <SettingsIcon />
          <span className="hide-s">Settings</span>
        </a>
      </header>
      {!source.simulation && <UpdateBar />}
      {route.name === "start" && <StartScreen />}
      {route.name === "production" && <ProductionScreen key={route.id} id={route.id} />}
      {route.name === "courses" && <CoursesScreen />}
      {route.name === "course" && <CourseScreen key={route.id} id={route.id} />}
      {route.name === "settings" && <SettingsScreen />}
      {route.name === "skills" && <SkillsScreen />}
      {source.simulation && <SimulationBar productionId={route.name === "production" ? route.id : undefined} />}
    </>
  );
}
