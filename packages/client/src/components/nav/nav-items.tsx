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
  HighlightOutlined,
  PushpinOutlined,
  ReadOutlined,
  ShareAltOutlined,
  TagsOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";

export interface NavItemSpec {
  key: string;
  icon: ReactNode;
  label: string;
}

export interface NavRailSpec {
  brandLabel: string;
  items: readonly NavItemSpec[];
  trash: boolean;
  projectOverview: boolean;
}

export const TRASH_ITEM: NavItemSpec = { key: "/trash", icon: <DeleteOutlined />, label: "回收站" };

export const NAV_RAIL_BY_KIND: Record<WorkspaceKind, NavRailSpec> = {
  novel: {
    brandLabel: "书架",
    items: [
      { key: "/writing", icon: <EditOutlined />, label: "写作" },
      { key: "/reading", icon: <BookOutlined />, label: "阅读" },
      { key: "/outline", icon: <ApartmentOutlined />, label: "大纲" },
      { key: "/canvas", icon: <DeploymentUnitOutlined />, label: "大纲画布" },
      { key: "/deduction", icon: <BranchesOutlined />, label: "剧情推演" },
      { key: "/characters", icon: <TeamOutlined />, label: "人物" },
      { key: "/setting", icon: <TagsOutlined />, label: "设定" },
      { key: "/locations", icon: <EnvironmentOutlined />, label: "地点" },
      { key: "/hooks", icon: <PushpinOutlined />, label: "伏笔" },
      { key: "/timeline", icon: <FieldTimeOutlined />, label: "时间轴" },
      { key: "/relations", icon: <ShareAltOutlined />, label: "关联" },
      { key: "/references", icon: <ReadOutlined />, label: "参考资料" },
      { key: "/stats", icon: <BarChartOutlined />, label: "码字统计" },
      { key: "/analysis", icon: <AreaChartOutlined />, label: "小说分析" },
      { key: "/health", icon: <AuditOutlined />, label: "作品体检" },
    ],
    trash: true,
    projectOverview: true,
  },
  practice: {
    brandLabel: "文风练习",
    items: [
      { key: "/author", icon: <UserOutlined />, label: "作家介绍" },
      { key: "/works", icon: <ReadOutlined />, label: "作品介绍" },
      { key: "/style", icon: <BulbOutlined />, label: "作家风格说明" },
      { key: "/practice", icon: <FormOutlined />, label: "文风练习" },
      { key: "/free", icon: <EditOutlined />, label: "自由练习" },
      { key: "/copy", icon: <HighlightOutlined />, label: "抄写练习" },
    ],
    trash: false,
    projectOverview: false,
  },
};
