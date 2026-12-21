---
name: 出逃计划
description: 朋友出游的行程手册与地图
colors:
  paper: "#fffefa"
  ink: "#21292a"
  muted: "#636966"
  line: "#e8e6df"
  red: "#ba3c24"
  soft: "#ffece3"
  day: "#fff4eb"
  pin: "#cc4427"
  visited: "#46705c"
  white: "#ffffff"
typography:
  display:
    fontFamily: "Microsoft YaHei UI, PingFang SC, sans-serif"
    fontSize: "clamp(26px, 2.2vw, 36px)"
    fontWeight: 850
    lineHeight: 1.35
    letterSpacing: "0.025em"
  body:
    fontFamily: "Microsoft YaHei UI, PingFang SC, sans-serif"
    fontSize: "15px"
    lineHeight: 1.6
  time:
    fontFamily: "system-ui"
    fontSize: "17px"
    fontWeight: 650
    lineHeight: 1.6
    letterSpacing: "-0.02em"
rounded:
  field: "9px"
  control: "8px"
  print: "10px"
  dialog: "18px"
spacing:
  row: "8px"
  stop: "10px"
  place: "17px"
components:
  button-primary:
    backgroundColor: "{colors.red}"
    textColor: "{colors.white}"
    rounded: "{rounded.control}"
    padding: "9px 12px"
  button-soft:
    backgroundColor: "{colors.soft}"
    textColor: "{colors.red}"
    rounded: "{rounded.control}"
  navigation:
    textColor: "{colors.red}"
    padding: "0 9px"
  day:
    backgroundColor: "{colors.day}"
    textColor: "{colors.red}"
    padding: "12px 9px"
  field:
    rounded: "{rounded.field}"
    padding: "10px"
  pin:
    backgroundColor: "{colors.pin}"
    textColor: "{colors.white}"
  map-note:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.print}"
    padding: "14px 18px"
---

# Design System: 出逃计划

## Overview

**Creative North Star: "套色版画旅行地图"**

暖白纸面衬托朱红色标记。每一站配一枚套色版画或一张旅行照片，插图与地点并排，给时间和路线留出空间。

电脑上，左侧行程和右侧地图同屏，方便核对顺序与方位。手机上用悬浮按钮切换两种视图，底部导航始终可用。

**Key Characteristics:**

- 朱红色下划线强调当前页和日期。
- 行程用虚线串联，地图用圆形编号标出地点。

## Colors

朱红用于记账按钮、活动标签和文字链接。淡杏色衬托选中日期。地图以砖红标出待游站点，以松绿标出走过的地点。暖白底配炭黑正文和灰色说明。

## Typography

中文优先使用微软雅黑 UI 与苹方。地点标题为 17px，下方说明为 13px，最多显示两行。手机旅行标题缩至 24px，地点标题为 16px，时间为 15px。

## Layout

桌面顶栏高 70px。行程栏占视口宽度的 42%，限制在 470 至 680px 之间，地图填满剩余空间。行程独立滚动，日期条吸顶并可横向滑动。1050px 及以下收紧为 455px。850px 及以下改为单视图，底部导航预留安全区。其余功能页采用最大宽度 860px 的居中版面。

## Elevation & Depth

行程以留白和细线分区。轻投影集中在地图编号、浮动控件、地点说明和手机视图切换按钮上，保证叠在地物上的信息清楚可读。

## Shapes

方形版画与地图说明框使用相同圆角。品牌图标向左倾斜 9 度。地图编号和同行头像使用圆形，日期标签保持直角。

## Components

时间与进度圆点上下排列。点击地点查看详情，已完成的站点降低不透明度并加删除线。站点方图宽 82px，手机缩至 68px，极窄屏缩至 56px。使用自选照片时维持方形裁切。

当前页和日期在桌面都有 3px 朱红下划线。手机底栏的活动页以文字颜色和字重区分。弹窗打开时轻微上移，系统减少动态效果时停用。

## Do's and Don'ts

- **Do** 保留文字标签、键盘焦点和减少动效设置。
- **Do** 明确标示示例、估价与查询来源。
- **Don't** 避免用装饰遮住出发时间和地点。
- **Don't** 避免只靠色彩表示已完成。

## 旅行中的手机操作

旅行日期内优先打开「在路上」。当天进度用细条和数字同时表达，当前站使用较大的地点版画，出发时间、地点名和路线分三行。松绿表示已完成或可用交通，朱红保留给导航主操作和迟到提示。切到「完整日程」保留原有路线时间轴。手机底栏按行程、路线工坊、记一笔、小队、账本排列，清单和回忆收在更多中。底栏留出系统安全区。

手机表单从底部打开，保留可见的标题、关闭键与提交动作。窄屏输入框用至少 16px 字号，主要点击区域至少 44px。横屏高度不足时取消表单吸顶。
