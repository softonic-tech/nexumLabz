export function Vial({ tone = "clear" }: { tone?: "amber" | "clear" | "copper" }) {
  return (
    <div className={`vial vial--${tone}`}>
      <div className="vial__cap" />
      <div className="vial__collar" />
      <div className="vial__body">
        <div className="vial__label" />
      </div>
    </div>
  );
}
