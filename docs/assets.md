# 地图与视觉素材

桌面参考 [Wanderlog](https://wanderlog.com/) 的地图与行程同屏安排、[Tripsy](https://tripsy.app/) 的旅行资料整合，以及 [TRIP](https://github.com/itskovacs/TRIP) 的自托管地点管理思路。界面、地点插画和排版独立制作。

- 地点插画 public/stamps.webp、public/travel.webp 和引导页 public/banner.webp 使用图像生成工具制作，作为类别示意。请以实际地标和地图识别入口。
- 公共数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，由 [OpenFreeMap](https://openfreemap.org/) 和 [OpenMapTiles](https://openmaptiles.org/) 提供。public/cq.gz 为重庆主城局部简化地图数据库，依据 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。仓库中的 gz 文件本身即为可下载的完整衍生数据，解压后是 JSON。公开底图的[离线使用条款](https://openfreemap.org/quick_start/)与[在线 OSM 瓦片政策](https://operations.osmfoundation.org/policies/tiles/)分别适用。
- 本地数据取自 OpenFreeMap 的 20261214_190122_pt 版本，缩放 13，x 为 6517–6523，y 为 3388–3393。按瓦片键 x-y 保存住宅用地、绿地、水域、河道、支路、次干道和主干道七层简化坐标，坐标系为瓦片内部 4096 单位。省略标签和大部分属性。显示名称是应用另外提供的少量位置注记。该地图适用于行程空间示意。请使用正式导航核对实际位置。
- 在线模式和范围外地点依赖网络。不主动缓存公共 OSM 栅格瓦片。使用时地图服务会接收到当前可视区域的瓦片请求。默认重庆示例使用本机地图。断网时可查看已经缓存的行程、插画和本地底图。自选图片与相册需要回连私有服务器。
- 联网图片通过 [Wikimedia Commons](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia) 检索。图片采用后以缩放 JPEG 副本保存，缩略图可能裁切显示，原始来源链接和接口提供的署名见地点详情。再分发前核对许可并补全必要的作者、许可链接及修改说明。
- UI 图标来自 [Lucide](https://lucide.dev/)，地图交互来自 [Leaflet](https://leafletjs.com/)。
