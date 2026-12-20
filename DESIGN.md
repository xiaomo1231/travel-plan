---
name: 出逃计划
description: 朋友出游的行程手册
colors:
  green: "#136957"
  pale: "#e4f3eb"
  yellow: "#ffcb5e"
  day: "#ffde8e"
  ink: "#193f39"
  muted: "#596f69"
  paper: "#f4f8f6"
  line: "#e4e9e3"
  white: "#ffffff"
typography:
  display:
    fontFamily: "Microsoft YaHei UI, PingFang SC, sans-serif"
    fontSize: "42px"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "0.02em"
  body:
    fontFamily: "Microsoft YaHei UI, PingFang SC, sans-serif"
    fontSize: "15px"
    lineHeight: 1.6
  time:
    fontFamily: "system-ui"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: "28px"
rounded:
  field: "9px"
  control: "11px"
  panel: "16px"
  cover: "22px"
spacing:
  row: "6px"
  group: "10px"
  columns: "20px"
components:
  button-primary:
    backgroundColor: "{colors.green}"
    textColor: "{colors.white}"
    rounded: "{rounded.control}"
    padding: "9px 13px"
  button-soft:
    backgroundColor: "{colors.pale}"
    textColor: "{colors.green}"
    rounded: "{rounded.control}"
  navigation:
    backgroundColor: "{colors.green}"
    padding: "11px 22px"
  day:
    backgroundColor: "{colors.day}"
  field:
    rounded: "{rounded.field}"
    padding: "10px"
  panel:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.panel}"
    padding: "24px 28px"
---

# Design System: 出逃计划

## Overview

**Creative North Star: "山城旅行手册"**

打开手册，缆车上的小狗和薄荷色天空先迎接同行的人。封面左侧留给旅行名称和日期，插画的重心靠右。

往下看，时间、地点与费用分开排列。桌面保留小队与账本摘要，手机把当天的安排放在前面。

**Key Characteristics:**

- 暖黄标记日期，深绿标记操作。
- 行程用虚线连接，浏览时可以沿时间往下读。

## Colors

松绿用于主要操作和当前导航，浅薄荷绿用于次要操作。缆车黄呼应品牌图标，浅黄表示选中日期。墨绿正文和灰绿说明在白色面板上形成层次。

## Typography

中文优先使用微软雅黑 UI 与苹方。桌面分区标题为 22px，地点为 18px，说明为 14px。手机封面标题缩至 26px，时间缩至 14px。

## Layout

内容区取 93% 与 1120px 中较小的宽度。侧栏宽 300px，与主栏相隔 20px。850px 及以下改为单列。610px 及以下的导航图标与文字上下排列，日期条支持横向滚动。

## Elevation & Depth

白色面板用 1px 浅色边框与页面分开，无阴影。弹窗以深绿色半透明背景遮罩聚焦当前操作。

## Shapes

封面裁切为大圆角，表单使用小圆角。同行人的首字头像使用圆形和白边，有少许重叠。

## Components

时间轴沿 28px 的进度列排布。勾选后显示完成标记和删除线。主按钮悬停加深，次按钮保留浅底。弹窗宽度上限 520px，进入时轻微上移，遵循系统减少动态效果设置。

## Do's and Don'ts

- **Do** 保留文字标签、键盘焦点和减少动效设置。
- **Do** 明确标示示例、估价与查询来源。
- **Don't** 避免用装饰遮住出发时间和地点。
- **Don't** 避免只靠色彩表示已完成。
