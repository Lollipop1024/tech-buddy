---
jobRole: Java全栈
tags: [Java, 面试]
title: Java 全栈工程师面试题（样例）
---

# Java 全栈工程师面试题（样例）

## 第一部分 Java 基础

### 集合与泛型

#### Q1. 请说明 HashMap 的底层结构与扩容机制

HashMap 在 JDK 8 之后由「数组 + 链表 + 红黑树」组成。当链表长度超过 8 且数组容量 ≥ 64 时，链表转为红黑树；反之退化为链表。

```java
// 默认初始容量 16，负载因子 0.75
Map<String, Object> map = new HashMap<>(16, 0.75f);
```

当元素数量超过 `容量 × 负载因子` 时触发扩容，容量翻倍并重新散列。

答案：HashMap 底层为数组 + 链表 + 红黑树；负载因子 0.75、默认容量 16；达到阈值后容量翻倍并 rehash。

#### Q2. 对比 ArrayList 与 LinkedList 的适用场景

| 维度 | ArrayList | LinkedList |
| --- | --- | --- |
| 随机访问 | O(1) | O(n) |
| 头插/删 | O(n) | O(1) |
| 内存开销 | 低 | 高（节点指针） |

答案：读多写少用 ArrayList；频繁头尾增删用 LinkedList。

## 第二部分 并发编程

### 线程与锁

#### Q3. synchronized 与 ReentrantLock 的区别

synchronized 是 JVM 内置锁，自动释放；ReentrantLock 需手动 unlock，支持可中断、公平锁与多条件变量。

⚠️ 易错陷阱：ReentrantLock 必须在 finally 中 unlock，否则异常时会死锁。

答案：synchronized 自动释放、不可中断；ReentrantLock 手动释放、支持中断与公平锁。
