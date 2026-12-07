// 左栏按工作区类型（`kind`）渲染的**唯一常量表**（DESIGN.md §导航与外壳「左栏按工作区类型渲染」）。
//
// 为什么是一张常量表而不是插件式注册表：新增工作区类型是「加一条 `kind`」（全量 = shared
// `WORKSPACE_DIRS` 键集），项集是产品决定、不是可扩展点；`Record<WorkspaceKind, NavRailSpec>`
// 让「加了 kind 忘了项集」在类型检查期就暴露。
// 图标一律 `@ant-design/icons`（导航用 Outlined，见 DESIGN.md `icon-button` 的图标纪律）。
import type { ReactNode } from "react";
import {
  ApartmentOutlined,
  AreaChartOutlined,
  AuditOutlined,
  BarChartOutlined,
  BookOutlined,
  BranchesOutlined,
  BulbOutlined,
  DeleteOutlined,
  DeploymentUnitOutlined,
  EditOutlined,
  EnvironmentOutlined,
  FieldTimeOutlined,
  FormOutlined,
  PushpinOutlined,
  ReadOutlined,
  ShareAltOutlined,
  TagsOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";

/** 一级导航项：`key` = 导航目标 path（= antd Menu key，点击直接 navigate(key)） */
export interface NavItemSpec {
  key: string;
  icon: ReactNode;
  label: string;
}

/** 一种工作区类型的左栏形态 */
export interface NavRailSpec {
  /** 顶部标识文案（`#/` 根首页入口）：小说 = 书架、练习 = 文风练习 */
  brandLabel: string;
  /** 一级导航项（顺序 = 渲染顺序） */
  items: readonly NavItemSpec[];
  /** 工具区（回收站）是否渲染——回收站是小说语义（练习数据物理删，无回收站概念） */
  trash: boolean;
  /** 书名按钮（`#/overview` 项目概览入口）是否渲染——练习工作区没有项目概览页 */
  projectOverview: boolean;
}

/** 回收站项（工具区；与创作导航之间在 `NavRail` 里插一条分隔线） */
export const TRASH_ITEM: NavItemSpec = { key: "/trash", icon: <DeleteOutlined />, label: "回收站" };

/** kind → 左栏形态（「概览」不占一级导航位：入口是书名按钮） */
export const NAV_RAIL_BY_KIND: Record<WorkspaceKind, NavRailSpec> = {
  novel: {
    brandLabel: "书架",
    items: [
      // 「写作」排在「大纲」之前（写作页 = 一级页，见 DESIGN.md `writing-page`）
      { key: "/writing", icon: <EditOutlined />, label: "写作" },
      // 阅读排在写作之后（只读面：目录 + 单章正文，见 DESIGN.md `reading-page`）
      { key: "/reading", icon: <BookOutlined />, label: "阅读" },
      { key: "/outline", icon: <ApartmentOutlined />, label: "大纲" },
      // 画布 = 大纲的观察面（只读呈现 + 摆位），排在大纲之后（DESIGN.md `outline-canvas`）
      { key: "/canvas", icon: <DeploymentUnitOutlined />, label: "大纲画布" },
      // 剧情推演排在大纲画布之后、人物之前（DESIGN.md `deduction-page`）；图标与大纲页推演边界徽标
      // 同一枚 `BranchesOutlined`（同一语义同一图标，不另选）
      { key: "/deduction", icon: <BranchesOutlined />, label: "剧情推演" },
      { key: "/characters", icon: <TeamOutlined />, label: "人物" },
      { key: "/setting", icon: <TagsOutlined />, label: "设定" },
      { key: "/locations", icon: <EnvironmentOutlined />, label: "地点" },
      { key: "/hooks", icon: <PushpinOutlined />, label: "伏笔" },
      { key: "/timeline", icon: <FieldTimeOutlined />, label: "时间轴" },
      { key: "/relations", icon: <ShareAltOutlined />, label: "关联" },
      { key: "/references", icon: <ReadOutlined />, label: "参考资料" },
      { key: "/stats", icon: <BarChartOutlined />, label: "码字统计" },
      // 小说分析排在码字统计之后（DESIGN.md `text-analysis-page`）：纯本地统计，与码字统计的「按天字数」互补
      { key: "/analysis", icon: <AreaChartOutlined />, label: "小说分析" },
      // 作品体检排在小说分析之后（DESIGN.md `diagnostics-page`）：确定性规则检查，只读、不调 LLM
      { key: "/health", icon: <AuditOutlined />, label: "作品体检" },
    ],
    trash: true,
    projectOverview: true,
  },
  practice: {
    brandLabel: "文风练习",
    // 练习工作区五项（顺序 = 素材 → 两种练习页面，见 DESIGN.md §导航与外壳「左栏按工作区类型渲染」）；
    // 顶部标识回根首页 `#/`，工具区与书名按钮不渲染，底部五入口保持不变
    items: [
      { key: "/author", icon: <UserOutlined />, label: "作家介绍" },
      { key: "/works", icon: <ReadOutlined />, label: "作品介绍" },
      { key: "/style", icon: <BulbOutlined />, label: "作家风格说明" },
      { key: "/practice", icon: <FormOutlined />, label: "文风练习" },
      { key: "/free", icon: <EditOutlined />, label: "自由练习" },
    ],
    trash: false,
    projectOverview: false,
  },
};
