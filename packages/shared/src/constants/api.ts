// API 路径前缀（**单源**：服务端路由注册与客户端请求封装同引）
//
// 为什么要有这个常量：`/api/v1` 此前在 server 的 index.ts 里作为 27 处字符串字面量出现、在 client 里
// 另有一份 `API_BASE` 常量——两处版本号（v1 → v2）只能靠记忆同步，且新挂一组路由时容易漏改。
//
// **不要给它加 `: string` 类型注解**：Hono 的 `app.route<SubPath extends string>` 依赖字面量类型做
// `MergePath` 推导，注解成 string 会让所有注册路径退化成 string（模板拼接处不再能推导）。
export const API_BASE_PATH = "/api/v1";
